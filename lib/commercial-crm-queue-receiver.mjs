// Unmounted Comercial receiver composition. All dependencies are server-owned.
// Pass existing readCommercialQueue and getCommercialJiraConfig; never caller inputs.
// No HTTP route, live credential, database, token verifier or new Jira adapter.
import {authorizeQueueRequest} from './crm-protocol/commercial-queue-protocol.mjs';
const summaryPattern=/^NIXINX (lead|consultation|support|claim|cancellation) (NXCASE-V1-[a-f0-9]{64})$/;
const validCursor=v=>typeof v==='string'&&v.length>0&&v.length<=4096&&!/[\r\n\x00]/.test(v);
const states=Object.freeze({'1':'OPEN','3':'IN_PROGRESS','10002':'WAITING','10001':'ESCALATED','10000':'DONE'});
const stateFor=id=>Object.hasOwn(states,id)?states[id]:'UNKNOWN';

export async function receiveCrmQueue({enabled,privacyVerified,envelope,workloadProof,deps,now}={}){
 if(enabled!==true||privacyVerified!==true||!deps||
   ['verifyWorkloadProof','verifyOperatorProof','loadCommercialOperators','reserveOnce','ownsCursor','getJiraConfig','readQueue','resolveAuthorizedBinding','issueCursor'].some(k=>typeof deps[k]!=='function'))return {status:'UNAVAILABLE'};
 try{
  const authorized=await authorizeQueueRequest({enabled,envelope,workloadProof,now,
    verifyWorkloadProof:deps.verifyWorkloadProof,verifyOperatorProof:deps.verifyOperatorProof,
    loadCommercialOperators:deps.loadCommercialOperators,reserveOnce:deps.reserveOnce,ownsCursor:deps.ownsCursor});
  if(!authorized)return {status:'DENIED'};
  return await readAuthorizedCrmQueue({authorized,deps});
 }catch{console.warn('[CRM_PILOT] QUEUE_PROCESS_FAILED');return {status:'UNAVAILABLE'};}
}

// Internal only: callers MUST supply the freshly verified identity from the
// same request, with an explicit queue grant and durable nonce reservation.
export async function readAuthorizedCrmQueue({authorized,deps}){
 try{
  // Resolve an opaque operator-bound cursor to a Jira page token only on the receiver.
  let upstream;
  if(authorized.cursor!==null){
   if(typeof deps.resolveCursor!=='function')return {status:'DENIED'};
   upstream=await deps.resolveCursor({identity:authorized.identity,cursor:authorized.cursor});
   if(!validCursor(upstream))return {status:'DENIED'};
  }
  let config,raw;
  try{config=await deps.getJiraConfig();}catch{console.warn('[CRM_PILOT] JIRA_CONFIG_FAILED');return {status:'UNAVAILABLE'};}
  try{raw=await deps.readQueue(config,upstream);}catch{console.warn('[CRM_PILOT] JIRA_QUEUE_FAILED');return {status:'UNAVAILABLE'};}
  if(!raw||!Array.isArray(raw.items)||raw.items.length>25)throw Error('INVALID_QUEUE');
  console.info('[CRM_PILOT] JIRA_QUEUE_HAS_ROWS',raw.items.length>0);
  const items=[],seen=new Set();
  for(const row of raw.items){
   if(!row||typeof row.key!=='string'||!/^DEV-[1-9][0-9]{0,19}$/.test(row.key)||seen.has(row.key))throw Error('INVALID_QUEUE');
   seen.add(row.key);
   const match=typeof row.summary==='string'?summaryPattern.exec(row.summary):null;
   // DEV contains unrelated/synthetic issues. Never send their summary or even their key.
   if(!match){console.warn('[CRM_PILOT] QUEUE_SUMMARY_REJECTED');continue;}
   if(typeof row.statusId!=='string'||!/^\d{1,20}$/.test(row.statusId)||row.state!==stateFor(row.statusId)||typeof row.updated!=='string'||row.updated.length>64||!Number.isFinite(Date.parse(row.updated)))throw Error('INVALID_QUEUE');
   // The source binding must independently establish authorization, consent, exact
   // issue/key/ref/category and current source identity. A summary alone is not proof.
   if(await deps.resolveAuthorizedBinding({identity:authorized.identity,key:row.key,reference:match[2],category:match[1]})!==true){console.warn('[CRM_PILOT] QUEUE_BINDING_REJECTED');continue;}
   items.push({key:row.key,summary:'NIXINX '+match[1]+' '+match[2],state:row.state,statusId:row.statusId,updated:new Date(row.updated).toISOString()});
  }
  if(raw.nextPageToken===undefined)return {status:'OK',page:{items}};
  if(!validCursor(raw.nextPageToken)||raw.nextPageToken===upstream)throw Error('INVALID_QUEUE');
  const token=await deps.issueCursor({identity:authorized.identity,upstreamToken:raw.nextPageToken});
  if(!validCursor(token)||token===raw.nextPageToken||token===authorized.cursor)throw Error('INVALID_CURSOR');
  return {status:'OK',page:{items,nextPageToken:token}};
 }catch{console.warn('[CRM_PILOT] QUEUE_PROCESS_FAILED');return {status:'UNAVAILABLE'};}
}
