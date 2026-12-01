// Single unmounted assembly of existing CRM receiver modules. No new route.
import 'server-only';
import type {App} from 'firebase-admin/app';
import {createCommercialCrmAuthorization} from './commercial-crm-authorization';
import {createCrmTransportStore} from './commercial-crm-transport-store';
import {createCommercialBindingResolver,createCommercialCaseReader,createCommercialOriginalSourcePolicy,createCommercialPilotTransitionWriter,type PilotTransitionIntent,type PilotReadEvidence} from './commercial-crm-binding-resolver';
import {getCommercialJiraConfig} from './commercial-jira-oauth';
import {describeCommercialCase} from './commercial-case-intake';
import {readCommercialQueue} from './commercial-request-queue';
import {canExecuteApprovedPilotWrite,PILOT_WRITE_EXPIRES} from './crm-protocol/pilot-write-policy.mjs';
import {createCrmQueueHttpHandler} from './commercial-crm-queue-http-handler.mjs';

// Timing only: fixed internal phase names and elapsed milliseconds; never
// log proof, identity, source data, URLs, payloads or error contents.
async function timed<T>(phase:string,task:()=>Promise<T>):Promise<T>{
 const started=performance.now();
 try{return await task();}finally{console.info('[CRM_TIMING]',phase,Math.round(performance.now()-started));}
}
type Pilot={key:string;sourceId:string};
export function createCommercialCrmReceiver({app,enabled,privacyVerified,transportVerified,sourceEvidenceVerified,pilot,authorizePilotWrite}:{app:App;enabled:boolean;privacyVerified:boolean;transportVerified:boolean;sourceEvidenceVerified:boolean;pilot?:Pilot;authorizePilotWrite?:(intent:PilotTransitionIntent)=>Promise<boolean>}){
 // Owner-authorized synthetic-only pilot is separate from global privacy/source verification.
 // Invalid configured scope must fail closed; no unscoped fallback.
 if(pilot!==undefined&&(!/^DEV-[1-9][0-9]{0,19}$/.test(pilot.key)||! /^[A-Za-z0-9]{20}$/.test(pilot.sourceId)))throw Error('CRM_PILOT_SCOPE_INVALID');
 const scoped=pilot!==undefined;
 const scope=pilot?Object.freeze({...pilot,reference:describeCommercialCase({collection:'marketing_leads',id:pilot.sourceId,kind:'lead'}).reference}):undefined;
 const privacyAllowed=privacyVerified===true||scoped;
 const sourceAllowed=sourceEvidenceVerified===true||scoped;
 // The server caller must verify actual privacy, source and storage preconditions.
 // The approved design alone is not a runtime verification.
 if(enabled!==true||!privacyAllowed||transportVerified!==true||
    process.env.VERCEL!=='1'||process.env.VERCEL_ENV!=='production'||
    process.env.CRM_RECEIVER_AUTH_ENABLED!=='true'||process.env.JIRA_INTEGRATION_ENABLED!=='true'||
    process.env.FIRESTORE_EMULATOR_HOST!==undefined||process.env.FIREBASE_AUTH_EMULATOR_HOST!==undefined||
    app?.options.projectId!=='nixinx-bt'||!sourceAllowed)throw Error('CRM_RECEIVER_UNAVAILABLE');
 const originalPolicy=createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified:sourceAllowed});
 const authorizeOriginalSource:Parameters<typeof createCommercialCrmAuthorization>[0]['authorizeOriginalSource']=async input=>{
  if(scope&&(input.key!==scope.key||input.source.collection!=='marketing_leads'||input.source.kind!=='lead'||input.source.id!==scope.sourceId||input.data.qaFixture!==scope.sourceId||input.data.jiraCase?.reference!==scope.reference)){console.warn('[CRM_PILOT] SOURCE_SCOPE_REJECTED');return false;}
  return originalPolicy(input);
 };
 const auth=createCommercialCrmAuthorization({enabled,privacyVerified:privacyAllowed,authorizeOriginalSource});
 const store=createCrmTransportStore({app,approved:transportVerified});
 return async (request:Request)=>{
  const requestAuth=auth.beginRequest();
  const shared={app,getJiraConfig:getCommercialJiraConfig};
  // Fresh holder confined to this HTTP request and configured synthetic scope.
  // Do not pass it to the write adapter or retain it between requests.
  const pilotReadEvidence:PilotReadEvidence|undefined=scope?{scope}:undefined;
  const resolveAuthorizedBinding=createCommercialBindingResolver({...shared,parallelPilotRead:scoped,pilotReadEvidence,authorizeSource:requestAuth.authorizeQueueSource});
  const readCase=createCommercialCaseReader({...shared,parallelPilotRead:scoped,pilotReadEvidence,enabled,privacyVerified:privacyAllowed,authorizeCaseRead:requestAuth.authorizeCaseRead,authorizeTransitionRead:requestAuth.authorizeTransitionRead});
  const writePolicy=scope&&typeof authorizePilotWrite==='function'?async(intent:PilotTransitionIntent)=>intent.key===scope.key&&intent.transitionId==='21'&&intent.expectedState==='IN_PROGRESS'&&await requestAuth.authorizeCaseOperation({identity:intent.identity,key:intent.key,operation:'case.read'})===true&&await requestAuth.authorizeCaseOperation({identity:intent.identity,key:intent.key,operation:'case.transitions.read'})===true&&canExecuteApprovedPilotWrite({scope:process.env.CRM_PILOT_CASE,identity:intent.identity,operators:await requestAuth.loadCommercialOperators(),intent})&&await authorizePilotWrite(intent)===true:undefined;
  const writer=scope&&writePolicy?createCommercialPilotTransitionWriter({...shared,pilot:scope,authorizeCaseRead:requestAuth.authorizeCaseRead,authorizeTransitionRead:requestAuth.authorizeTransitionRead,authorizePilotWrite:writePolicy,reservePilotWrite:intent=>store.reservePilotTransition({identity:intent.identity,reference:scope.reference,transitionId:intent.transitionId,expiresAt:PILOT_WRITE_EXPIRES/1000}),finalizePilotWrite:(intent,status)=>store.finalizePilotTransition({identity:intent.identity,reference:scope.reference,transitionId:intent.transitionId,status})}):undefined;
  const handler=createCrmQueueHttpHandler({enabled,privacyVerified:privacyAllowed,pilotWorkspaceKey:scope?.key,deps:{
   ...requestAuth,...store,
   verifyWorkloadProof:input=>timed('WORKLOAD_VERIFY',()=>requestAuth.verifyWorkloadProof(input)),
   verifyOperatorProof:proof=>timed('OPERATOR_VERIFY',()=>requestAuth.verifyOperatorProof(proof)),
   loadCommercialOperators:()=>timed('REGISTRY_READ',()=>requestAuth.loadCommercialOperators()),
   reserveOnce:input=>timed('NONCE_RESERVE',()=>store.reserveOnce(input)),
   getJiraConfig:()=>timed('JIRA_CONFIG',()=>getCommercialJiraConfig()),
   ...(writePolicy&&writer?{authorizeTransitionWrite:writePolicy,executeTransition:writer}:{}),
   readQueue:(config,token)=>timed('JIRA_QUEUE',()=>readCommercialQueue(config,token,fetch,scope?.key)),
   resolveAuthorizedBinding:input=>{
    if(scope&&(input.key!==scope.key||input.reference!==scope.reference||input.category!=='lead')){console.warn('[CRM_PILOT] QUEUE_SCOPE_REJECTED');return Promise.resolve(false);}
    return timed('QUEUE_BINDING',()=>resolveAuthorizedBinding(input));
   },
   readCase:input=>scope&&input.key!==scope.key?Promise.resolve({status:'DENIED'}):timed('CASE_READ',()=>readCase(input))
  }});
  return handler(request);
 };
}
