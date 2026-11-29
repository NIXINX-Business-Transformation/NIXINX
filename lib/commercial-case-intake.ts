// UX-03: unmounted, server-only orchestration contract. Not authorization or persistence.
import {createHash} from 'node:crypto';
import type {Config} from './commercial-request-queue';
export type Source =
 | {collection:'marketing_leads';id:string;kind:'lead'}
 | {collection:'marketing_assessment_notifications';id:string;kind:'consultation'}
 | {collection:'commercial_support_requests';id:string;kind:'support'|'claim'|'cancellation'};
export type Case = {reference:string;category:Source['kind'];summary:string;description:string};
type Linked = {issueKey:string;issueId:string;serviceDeskId?:unknown;requestTypeId?:unknown};
type Reservation =
 | {status:'RESERVED';attempt:string}
 | {status:'LINKED';issueKey:string;issueId:string}
 | {status:'REVIEW'};
export type Result = {status:'LINKED';issueKey:string;issueId:string}|{status:'REVIEW'};
export type CaseStore = {
 // Must atomically reserve against a verified existing source record, using a transaction.
 // PENDING/UNKNOWN/failed finalization never permit a second automatic reservation.
 reserve(source:Source,record:Case):Promise<Reservation>;
 // Must conditionally finalize the same reservation/attempt; no overwriting another binding.
 finalize(source:Source,reference:string,attempt:string,result:Result):Promise<void>;
};
const cloud='550cce4c-1445-4d1a-bcdf-91128478241a';
const endpoint='https://api.atlassian.com/ex/jira/'+cloud+'/rest/servicedeskapi/request';
const validId=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v);
function validLink(v:unknown):v is Linked {
 if(!v||typeof v!=='object')return false;
 const r=v as Record<string,unknown>;
 return typeof r.issueKey==='string'&&/^DEV-[1-9][0-9]{0,19}$/.test(r.issueKey)&&validId(r.issueId);
}
// Shared strict JSM identity predicate for creation and reconciliation.
export function matchesCommercialRequestMetadata(value:unknown):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const record=value as Record<string,unknown>;
 const valid=(v:unknown)=>v==='1'||v===1;
 function agrees(flatKey:string,nestedKey:string):boolean{
  const flat=record[flatKey],raw=record[nestedKey];
  const nested=raw&&typeof raw==='object'&&!Array.isArray(raw)?(raw as Record<string,unknown>).id:undefined;
  if(flat!==undefined&&!valid(flat))return false;
  if(raw!==undefined&&!valid(nested))return false;
  return valid(flat)||valid(nested);
 }
 return agrees('serviceDeskId','serviceDesk')&&agrees('requestTypeId','requestType');
}
export function describeCommercialCase(source:Source):Case{
 if(!source||typeof source.id!=='string')throw Error('INVALID_CASE_SOURCE');
 const valid=source.collection==='marketing_leads'?source.kind==='lead'&&/^[A-Za-z0-9]{20}$/.test(source.id):
 source.collection==='marketing_assessment_notifications'?source.kind==='consultation'&&/^consultation-requested:NX-[A-Za-z0-9]{8}$/.test(source.id):
 source.collection==='commercial_support_requests'&&['support','claim','cancellation'].includes(source.kind)&&/^[a-f0-9]{64}$/.test(source.id);
 if(!valid)throw Error('INVALID_CASE_SOURCE');
 // Correlation is stable across category changes; the store must reject inconsistent source/category.
 const reference='NXCASE-V1-'+createHash('sha256').update(JSON.stringify([source.collection,source.id])).digest('hex');
 return {reference,category:source.kind,summary:'NIXINX '+source.kind+' '+reference,description:'Review the original record using the authorized NIXINX operator workflow. Reference: '+reference};
}
function assertConfig(c:Config):void{
 if(!c.enabled||c.cloudId!==cloud||c.projectKey!=='DEV'||typeof c.authorization!=='string'||c.authorization.length>16384||!/^Bearer [A-Za-z0-9._~+\/=-]+$/.test(c.authorization))throw Error('JIRA_NOT_CONFIGURED');
}
// Only invoke after source consent/ownership, project privacy, and explicit runtime authorization are verified.
// Never call from the browser, inside a retried DB transaction, or for historical backfill.
export async function submitCommercialCase(config:Config,source:Source,store:CaseStore,send:typeof fetch=fetch):Promise<Result>{
 assertConfig(config);
 const record=describeCommercialCase(source);
 const reservation=await store.reserve(source,record);
 if(reservation.status==='LINKED'){
  if(!validLink(reservation))throw Error('INVALID_CASE_BINDING');
  return {status:'LINKED',issueKey:reservation.issueKey,issueId:reservation.issueId};
 }
 if(reservation.status==='REVIEW')return {status:'REVIEW'};
 if(reservation.status!=='RESERVED'||typeof reservation.attempt!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(reservation.attempt))throw Error('INVALID_CASE_RESERVATION');
 let result:Result={status:'REVIEW'};
 try{
  const response=await send(endpoint,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{Authorization:config.authorization,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({serviceDeskId:'1',requestTypeId:'1',requestFieldValues:{summary:record.summary,description:record.description}})});
  if(response.status===201){
   const r=await response.json();
   if(validLink(r)&&matchesCommercialRequestMetadata(r)){
    result={status:'LINKED',issueKey:r.issueKey,issueId:r.issueId};
   }
  }
 }catch{/* An ambiguous external outcome is never an automatic retry. */}
 try{await store.finalize(source,record.reference,reservation.attempt,result);}
 catch{return {status:'REVIEW'};}
 return result;
}
