// UX-03 candidate: read existing source bindings only. No collection, index,
// write, credential, route or automatic reconciliation created by this module.
import type {App} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {describeCommercialCase,type Source} from './commercial-case-intake';
import {findCommercialCaseEvidence,type PilotExactRecord} from './commercial-case-reconciliation';
import {readCommercialCaseDetail,readCommercialTransitionsById,executeCommercialTransitionCandidate,type Config} from './commercial-request-queue';

type Identity=Readonly<{projectId:string;uid:string;issuer:string;subject:string}>;
type Category=Source['kind'];
type Input={identity:Identity;key:string;reference:string;category:Category};
type Binding=Readonly<{key:string;issueId:string;reference:string;category:Category}>;
// Internal request-local evidence only. The receiver allocates a fresh holder
// for each scoped request; never persist or reuse it across requests or writes.
export type PilotReadEvidence={
 scope:Readonly<{key:string;sourceId:string;reference:string}>;
 verified?:Readonly<{identity:Identity;sourceId:string;attempt:string;binding:Binding;record?:PilotExactRecord}>;
};
type Options={
 app:App;
 // Explicit per-source authorization, evaluated against current original data.
 authorizeSource:(identity:Identity,source:Source,data:Readonly<FirebaseFirestore.DocumentData>)=>Promise<boolean>;
 // Trusted existing Comercial OAuth config, obtained only after authorization.
 getJiraConfig:()=>Promise<Config>;
 parallelPilotRead?:boolean;
 pilotReadEvidence?:PilotReadEvidence;
};
// Monotonic phase timing; values are never customer data.
async function timedRead<T>(phase:string,task:()=>Promise<T>):Promise<T>{
 const started=performance.now();
 try{return await task();}finally{console.info('[CRM_TIMING]',phase,Math.round(performance.now()-started));}
}
const keyPattern=/^DEV-[1-9][0-9]{0,19}$/;
const issueIdPattern=/^[1-9][0-9]{0,19}$/;
const referencePattern=/^NXCASE-V1-[a-f0-9]{64}$/;
const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function sourceFor(collection:string,id:string,category:Category):Source|null{
 if(collection==='marketing_leads'&&category==='lead')return {collection,id,kind:category};
 if(collection==='commercial_support_requests'&&(category==='support'||category==='claim'||category==='cancellation'))return {collection,id,kind:category};
 return null;
}
function verifyCurrentSource(source:Source,data:FirebaseFirestore.DocumentData):boolean{
 if(!(data.createdAt instanceof Timestamp))return false;
 if(source.kind==='lead')return data.source==='nixinx.com'&&data.schemaVersion===1&&data.consentAt instanceof Timestamp;
 if(source.kind==='consultation')return false; // Consent remains unaccredited.
 return data.kind===source.kind&&typeof data.uid==='string'&&data.uid.length>0;
}

function createResolver({app,authorizeSource,getJiraConfig,parallelPilotRead=false,pilotReadEvidence}:Options){
 if(app.options.projectId!=='nixinx-bt'||typeof authorizeSource!=='function'||typeof getJiraConfig!=='function')throw Error('BINDING_RESOLVER_UNCONFIGURED');
 const db=getFirestore(app);
 return async ({identity,key,reference,category}:Omit<Input,'reference'|'category'>&Partial<Pick<Input,'reference'|'category'>>,keyOnly:boolean):Promise<Binding|null>=>{
  if(!identity||identity.projectId!=='nixinx-crm'||identity.issuer!=='https://accounts.google.com'||typeof identity.uid!=='string'||!identity.uid.length||identity.uid.length>128||typeof identity.subject!=='string'||!/^[0-9]{1,255}$/.test(identity.subject)||typeof key!=='string'||!keyPattern.test(key)||(!keyOnly&&(typeof reference!=='string'||!referencePattern.test(reference)||!category||!['lead','support','claim','cancellation'].includes(category))))return null;
  // Check every existing source collection for duplicate reference or issue-key
  // bindings, including consultation; never trust a category-supplied collection.
  // Bound each equality query to two results; ambiguity is denial, not first match.
  const collections=['marketing_leads','commercial_support_requests','marketing_assessment_notifications'] as const;
  const lookup=async(field:string,value:string)=> (await Promise.all(collections.map(collection=>db.collection(collection).where(field,'==',value).limit(2).get().then(s=>s.docs.map(doc=>({collection,doc})))))).flat();
  // For a detail request the caller supplies only a key; derive category and
  // reference from the original source rather than trusting client input.
  // For the already verified exact synthetic scope in THIS request, the
  // canonical reference is known. Start both independent uniqueness checks
  // together; still derive the source again from the fresh key result.
  const priorReference=keyOnly&&parallelPilotRead&&pilotReadEvidence?.verified?.identity===identity&&pilotReadEvidence.scope.key===key&&pilotReadEvidence.verified.binding.key===key&&pilotReadEvidence.verified.binding.reference===pilotReadEvidence.scope.reference?pilotReadEvidence.scope.reference:undefined;
  const lookupReference=keyOnly?priorReference:reference;
  const [keys,initialRefs]=await timedRead('SOURCE_KEY_LOOKUP',()=>Promise.all([lookup('jiraCase.issueKey',key),lookupReference===undefined?Promise.resolve(null):lookup('jiraCase.reference',lookupReference)]));
  if(keys.length!==1){console.warn('[CRM_PILOT] SOURCE_KEY_NOT_UNIQUE');return null;}
  const {collection,doc}=keys[0];
  if(keyOnly){
   const data=doc.data();
   category=collection==='marketing_leads'?'lead':collection==='commercial_support_requests'?data.kind:undefined;
   if(!category)return null;
   const candidate=sourceFor(collection,doc.id,category);
   if(!candidate)return null;
   try{reference=describeCommercialCase(candidate).reference;}catch{return null;}
  }
  if(!category||typeof reference!=='string'||!referencePattern.test(reference)||(priorReference!==undefined&&priorReference!==reference))return null;
  const refs=initialRefs??await timedRead('SOURCE_REFERENCE_LOOKUP',()=>lookup('jiraCase.reference',reference!));
  if(refs.length!==1||refs[0].collection!==collection||refs[0].doc.id!==doc.id){console.warn('[CRM_PILOT] SOURCE_REFERENCE_NOT_UNIQUE');return null;}
  const source=sourceFor(collection,doc.id,category);
  if(!source){console.warn('[CRM_PILOT] SOURCE_CATEGORY_REJECTED');return null;}
  try{if(describeCommercialCase(source).reference!==reference){console.warn('[CRM_PILOT] SOURCE_REFERENCE_REJECTED');return null;}}catch{console.warn('[CRM_PILOT] SOURCE_REFERENCE_INVALID');return null;}
  // Re-read exact original after candidate lookup; do not return any data.
  const current=await timedRead('SOURCE_EXACT_READ',()=>doc.ref.get());
  const data=current.data(),b=data?.jiraCase;
  if(!current.exists||!data||!verifyCurrentSource(source,data)||!object(b)||b.schemaVersion!==1||b.status!=='LINKED'||b.reference!==reference||b.category!==category||b.issueKey!==key||typeof b.issueId!=='string'||!issueIdPattern.test(b.issueId)||typeof b.attempt!=='string'||!attemptPattern.test(b.attempt)){console.warn('[CRM_PILOT] SOURCE_BINDING_INVALID');return null;}
  if(await timedRead('SOURCE_POLICY',()=>authorizeSource(identity,source,data))!==true){console.warn('[CRM_PILOT] SOURCE_POLICY_REJECTED');return null;}
  // A composed pilot read already proved the exact same immutable Jira
  // binding while authorizing the queue. The separate case path above STILL
  // checks fresh uniqueness across all source collections, exact original,
  // and case/transition purpose. Only reuse the immutable proof, not any
  // source authorization or state. The case reader still reads exact Jira
  // detail and brackets transition metadata with fresh detail readback.
  const scopedEvidence=parallelPilotRead&&pilotReadEvidence&&source.collection==='marketing_leads'&&source.kind==='lead'&&pilotReadEvidence.scope.key===key&&pilotReadEvidence.scope.sourceId===source.id&&pilotReadEvidence.scope.reference===reference?pilotReadEvidence:undefined;
  const binding=Object.freeze({key,issueId:b.issueId,reference,category});
  const prior=scopedEvidence?.verified;
  if(keyOnly&&prior){
   if(prior.identity!==identity||prior.sourceId!==source.id||prior.attempt!==b.attempt||prior.binding.key!==key||prior.binding.reference!==reference||prior.binding.issueId!==b.issueId||prior.binding.category!==category)return null;
   console.info('[CRM_TIMING]','JIRA_RECONCILE_REUSED',0);
   return binding;
  }
  const evidence=await timedRead('JIRA_RECONCILE',async()=>findCommercialCaseEvidence(await getJiraConfig(),source,fetch,parallelPilotRead,!keyOnly&&!!scopedEvidence));
  if(evidence.status==='CANDIDATE'&&evidence.issueKey===key&&evidence.issueId===b.issueId&&evidence.reference===reference){
   if(!keyOnly&&scopedEvidence)scopedEvidence.verified=Object.freeze({identity,sourceId:source.id,attempt:b.attempt,binding,...(evidence.record?{record:evidence.record}:{})});
   return binding;
  }
  console.warn('[CRM_PILOT] JIRA_EVIDENCE_REJECTED');return null;
 };
}

// Existing queue API remains unchanged.
export function createCommercialBindingResolver(options:Options){
 const resolve=createResolver(options);
 return async (input:Input):Promise<boolean>=> (await resolve(input,false))!==null;
}
// Separate operation-specific source policy, not a queue.read grant.
export function createCommercialCaseBindingResolver(options:Omit<Options,'authorizeSource'>&{authorizeCaseRead:Options['authorizeSource']}){
 const resolve=createResolver({...options,authorizeSource:options.authorizeCaseRead});
 return async (input:Pick<Input,'identity'|'key'>):Promise<Binding|null>=>resolve({identity:input.identity,key:input.key},true);
}

// Unmounted composition: identity must come from an independently verified,
// operation-bound request. A caller's asserted identity is not authentication.
// No transition execution, no credentials, no endpoint or automatic activation.
export function createCommercialCaseReader(options:Omit<Options,'authorizeSource'>&{enabled:boolean;privacyVerified:boolean;authorizeCaseRead:Options['authorizeSource'];authorizeTransitionRead:Options['authorizeSource']}){
 const detail=createCommercialCaseBindingResolver(options);
 const transition=createCommercialCaseBindingResolver({...options,authorizeCaseRead:async(identity,source,data)=>
  await options.authorizeCaseRead(identity,source,data)===true&&await options.authorizeTransitionRead(identity,source,data)===true});
 return async (input:Pick<Input,'identity'|'key'>&{operation:'case.read'|'case.transitions.read'})=>{
  if(options.enabled!==true||options.privacyVerified!==true)return {status:'UNAVAILABLE'} as const;
  if(!input||!['case.read','case.transitions.read'].includes(input.operation))return {status:'DENIED'} as const;
  try{
   const binding=await (input.operation==='case.read'?detail:transition)(input);
   if(!binding)return {status:'DENIED'} as const;
   const config=await options.getJiraConfig();
   // Only transitions may reuse the earlier exact snapshot as their BEFORE
   // observation. The fresh source/binding and independent grants were checked
   // by the resolver above; no state is returned from the earlier snapshot.
   const prior=options.pilotReadEvidence?.verified;
   const before=input.operation==='case.transitions.read'&&options.parallelPilotRead&&prior?.identity===input.identity&&options.pilotReadEvidence?.scope.key===binding.key&&options.pilotReadEvidence.scope.reference===binding.reference&&prior.sourceId===options.pilotReadEvidence.scope.sourceId&&prior.binding.key===binding.key&&prior.binding.issueId===binding.issueId&&prior.binding.reference===binding.reference&&prior.binding.category===binding.category&&prior.record?.key===binding.key&&prior.record.category===binding.category?prior.record:undefined;
   if(before)console.info('[CRM_TIMING]','JIRA_DETAIL_BEFORE_REUSED',0);
   const record=before??await timedRead('JIRA_DETAIL',()=>readCommercialCaseDetail(config,binding));
   if(input.operation==='case.read')return {status:'OK',record} as const;
   const rows=await timedRead('JIRA_TRANSITIONS',()=>readCommercialTransitionsById(config,binding.issueId));
   const current=await timedRead('JIRA_DETAIL_READBACK',()=>readCommercialCaseDetail(config,binding));
   if(current.state!==record.state||current.updated!==record.updated)return {status:'UNAVAILABLE'} as const;
   // Metadata only, not an executable action. Do not expose arbitrary Jira
   // labels, custom field names or resolution names. Screened/required-field
   // transitions are explicitly marked for later workflow-specific handling.
   return {status:'OK',record:current,transitions:rows.map(row=>({id:row.id,targetState:row.targetState,requiresInput:row.hasScreen||row.requiredFields.length>0}))} as const;
  }catch{return {status:'UNAVAILABLE'} as const;}
 };
}

// Candidate original-source policy for the existing authenticated support workflow.
// Call only after verification of actual server-side provenance and approved service purpose.
// The resolver still checks the canonical, unique linked binding before calling this policy.
export function createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified}:{app:App;sourceEvidenceVerified:boolean}):Parameters<typeof import('./commercial-crm-authorization').createCommercialCrmAuthorization>[0]['authorizeOriginalSource']{
 if(app.options.projectId!=='nixinx-bt'||sourceEvidenceVerified!==true||process.env.FIREBASE_AUTH_EMULATOR_HOST!==undefined||process.env.FIRESTORE_EMULATOR_HOST!==undefined)throw Error('CRM_SOURCE_POLICY_UNVERIFIED');
 const auth=getAuth(app);
 return async ({operation,key,source,data})=>{
  if(!source||!data||!['queue.read','case.read','case.transitions.read'].includes(operation)||!/^DEV-[1-9][0-9]{0,19}$/.test(key)||data.jiraCase?.issueKey!==key)return false;
  if(source.collection==='marketing_leads'&&source.kind==='lead'){
   // Only positive current state from the original server-created record.
   // Legacy documents are denied; no backfill or inference from consentAt.
   try{describeCommercialCase(source);}catch{return false;}
   return data.source==='nixinx.com'&&data.schemaVersion===1&&data.status==='new'&&
    data.privacyNoticeVersion==='2026-11-30'&&data.crmFollowUpConsent==='ACTIVE'&&
    data.createdAt instanceof Timestamp&&data.consentAt instanceof Timestamp&&
    data.consentAt.toMillis()<=Date.now()&&data.createdAt.toMillis()<=Date.now();
  }
  // Zite remains denied. Marketing preferences are not a grant.
  if(source.collection!=='commercial_support_requests'||!['support','claim','cancellation'].includes(source.kind))return false;
  if(!['queue.read','case.read','case.transitions.read'].includes(operation)||!/^DEV-[1-9][0-9]{0,19}$/.test(key)||!data||data.jiraCase?.issueKey!==key||
    data.kind!==source.kind||data.status!=='OPEN'||!(data.createdAt instanceof Timestamp)||
    typeof data.uid!=='string'||!data.uid.length||data.uid.length>128||
    typeof data.email!=='string'||!data.email.length||data.email.length>254||
    (source.kind==='cancellation'?(typeof data.appId!=='string'||!data.appId.length):data.appId!==null))return false;
  try{
   describeCommercialCase(source);
   const holder=await auth.getUser(data.uid);
   // Verify the current owner of the original authenticated request, not the
   // CRM operator's identity. No account or profile information is returned.
   return holder.uid===data.uid&&holder.disabled===false&&holder.emailVerified===true&&
    typeof holder.email==='string'&&holder.email.toLowerCase()===data.email.toLowerCase();
  }catch{return false;}
 };
}


// Candidate only; the current production route supplies no write approval.
export type PilotTransitionIntent=Readonly<{identity:Identity;key:string;operation:'case.transition.execute';transitionId:string;expectedState:import('./commercial-request-queue').QueueState;expectedUpdated:string}>;
type PilotTransitionOptions=Omit<Options,'authorizeSource'>&{pilot:Readonly<{key:string;sourceId:string;reference:string}>;authorizeCaseRead:Options['authorizeSource'];authorizeTransitionRead:Options['authorizeSource'];authorizePilotWrite:(intent:PilotTransitionIntent)=>Promise<boolean>;reservePilotWrite:(intent:PilotTransitionIntent)=>Promise<boolean>;finalizePilotWrite:(intent:PilotTransitionIntent,status:string)=>Promise<boolean>};
export function createCommercialPilotTransitionWriter(options:PilotTransitionOptions){
 const {pilot,app,authorizePilotWrite}=options;
 const scoped=(source:Source,data:Readonly<FirebaseFirestore.DocumentData>)=>source.collection==='marketing_leads'&&source.kind==='lead'&&source.id===pilot.sourceId&&data.qaFixture===pilot.sourceId&&data.jiraCase?.reference===pilot.reference&&data.jiraCase?.issueKey===pilot.key;
 return async(intent:PilotTransitionIntent)=>{
  if(!intent||intent.operation!=='case.transition.execute'||intent.key!==pilot.key||intent.transitionId!=='21'||intent.expectedState!=='IN_PROGRESS'||typeof authorizePilotWrite!=='function')return {status:'DENIED'} as const;
  try{
   if(await authorizePilotWrite(intent)!==true)return {status:'DENIED'} as const;
   const sourcePolicy:Options['authorizeSource']=async(identity,source,data)=>scoped(source,data)&&await options.authorizeCaseRead(identity,source,data)===true&&await options.authorizeTransitionRead(identity,source,data)===true;
   const resolve=createCommercialCaseBindingResolver({...options,authorizeCaseRead:sourcePolicy});
   const binding=await resolve(intent);
   if(!binding||binding.category!=='lead'||binding.reference!==pilot.reference)return {status:'DENIED'} as const;
   const source:Source={collection:'marketing_leads',id:pilot.sourceId,kind:'lead'};
   const reauthorize=async()=>{
    if(await authorizePilotWrite(intent)!==true)return false;
    const snap=await getFirestore(app).collection(source.collection).doc(source.id).get();
    const data=snap.data(),b=data?.jiraCase;
    return !!(snap.exists&&data&&verifyCurrentSource(source,data)&&object(b)&&b.schemaVersion===1&&b.status==='LINKED'&&b.category==='lead'&&b.issueKey===binding.key&&b.issueId===binding.issueId&&b.reference===binding.reference&&typeof b.attempt==='string'&&attemptPattern.test(b.attempt)&&await sourcePolicy(intent.identity,source,data)&&await authorizePilotWrite(intent)===true);
   };
   let reserved=false;
   const result=await executeCommercialTransitionCandidate(await options.getJiraConfig(),binding,{transitionId:intent.transitionId,expectedState:intent.expectedState,expectedUpdated:intent.expectedUpdated,expectedTargetState:'DONE',expectedResolutionId:'10000'},reauthorize,fetch,async()=>{
    reserved=await options.reservePilotWrite(intent);return reserved;
   });
   if(reserved){try{if(await options.finalizePilotWrite(intent,result.status)!==true)return {status:'REVIEW'} as const;}catch{return {status:'REVIEW'} as const;}}
   return result;
  }catch{return {status:'UNAVAILABLE'} as const;}
 };
}
