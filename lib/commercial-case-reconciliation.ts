// UX-03: unmounted, read-only reconciliation evidence. No link writes or retries.
// Caller must authorize the operator and source before invoking this adapter.
import {describeCommercialCase,matchesCommercialRequestMetadata,type Source} from './commercial-case-intake';
import {queueState,type Config,type QueueState} from './commercial-request-queue';
const cloud='550cce4c-1445-4d1a-bcdf-91128478241a';
const base='https://api.atlassian.com/ex/jira/'+cloud;
export type PilotExactRecord=Readonly<{key:string;category:'lead';state:QueueState;updated:string}>;
type Evidence={status:'CANDIDATE';issueKey:string;issueId:string;reference:string;record?:PilotExactRecord}|{status:'REVIEW'};
const review=():Evidence=>({status:'REVIEW'});
function obj(x:unknown):Record<string,unknown>|undefined{
 return x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;
}
const id=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
export async function findCommercialCaseEvidence(config:Config,source:Source,send:typeof fetch=fetch,parallelPilotRead=false,includePilotRecord=false):Promise<Evidence>{
 if(!config.enabled||config.cloudId!==cloud||config.projectKey!=='DEV'||typeof config.authorization!=='string'||config.authorization.length>16384||!/^Bearer [A-Za-z0-9._~+\/=-]+$/.test(config.authorization))throw Error('JIRA_NOT_CONFIGURED');
 const expected=describeCommercialCase(source);
 // Only generated correlation enters JQL; no operator-provided query or source id.
 // A zero/partial/ambiguous result NEVER proves absence (indexing can lag).
 const headers={Authorization:config.authorization,Accept:'application/json'};
 try{
  const res=await send(base+'/rest/api/3/search/jql',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({jql:'project = DEV AND summary ~ "\\"'+expected.reference+'\\"" ORDER BY key ASC',fields:['summary','project','issuetype','customfield_10010'],maxResults:25}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!res.ok){console.warn('[CRM_PILOT] RECONCILIATION_SEARCH_HTTP',res.status);return review();}
  const page=obj(await res.json());
  if(!page||page.isLast!==true||!Array.isArray(page.issues)||page.issues.length!==1||page.nextPageToken!==undefined){console.warn('[CRM_PILOT] RECONCILIATION_SEARCH_NOT_UNIQUE');return review();}
  const row=obj(page.issues[0]),fields=obj(row?.fields);
  const project=obj(fields?.project),issueType=obj(fields?.issuetype);
  const requestType=obj(obj(fields?.customfield_10010)?.requestType);
  if(!row||typeof row.key!=='string'||!/^DEV-[1-9][0-9]{0,19}$/.test(row.key)||!id(row.id)||fields?.summary!==expected.summary||project?.key!=='DEV'||project?.id!=='10000'||issueType?.id!=='10001'||!requestType||String(requestType.id)!=='1'||String(requestType.serviceDeskId)!=='1'||String(requestType.issueTypeId)!=='10001'){console.warn('[CRM_PILOT] RECONCILIATION_JIRA_METADATA_REJECTED');return review();}
  const pilotExact=source.collection==='marketing_leads'&&source.kind==='lead'&&process.env.CRM_PILOT_CASE===row.key+':'+source.id;
  const snapshotRequested=parallelPilotRead&&pilotExact&&includePilotRecord;
  let record:PilotExactRecord|undefined;
  const getExact=()=>send(base+'/rest/api/3/issue/'+encodeURIComponent(row.id as string)+'?fields=summary,project,issuetype,customfield_10010'+(snapshotRequested?',status,updated':''),{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  const getJsm=()=>send(base+'/rest/servicedeskapi/request/'+encodeURIComponent(row.key as string)+'?expand=serviceDesk&expand=requestType',{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  // The existing synthetic read pilot regularly needs both independent
  // checks. Start them together, but still require each applicable proof.
  // Do not alter reconciliation ordering for write or non-pilot callers.
  const [jsm,prefetchedExact]=parallelPilotRead&&pilotExact?await Promise.all([getJsm(),getExact()]):[await getJsm(),undefined];
  if(!jsm.ok){console.warn('[CRM_PILOT] RECONCILIATION_JSM_HTTP',jsm.status);return review();}
  const actual=obj(await jsm.json());
  if(!actual||actual.issueKey!==row.key||String(actual.issueId)!==row.id){console.warn('[CRM_PILOT] RECONCILIATION_JSM_ID_REJECTED');return review();}
  const valid=(v:unknown)=>v==='1'||v===1;
  const complete=matchesCommercialRequestMetadata(actual);
  if(!complete){
   // The prior same-token proof (scripts/jira-readonly-proof.mjs) established
   // that JSM can omit metadata while Jira's explicit Customer Request Type
   // field supplies the binding. For the exact synthetic pilot, corroborate
   // omissions with a fresh immutable-ID read; never accept contradictions.
   const consistent=(flat:string,nested:string)=>{
    const v=actual[flat],n=actual[nested];
    return (v===undefined||valid(v))&&(n===undefined||valid(obj(n)?.id));
   };
   const deskMissing=actual.serviceDeskId===undefined&&actual.serviceDesk===undefined;
   const typeMissing=actual.requestTypeId===undefined&&actual.requestType===undefined;
   if((!deskMissing&&!typeMissing)||!consistent('serviceDeskId','serviceDesk')||!consistent('requestTypeId','requestType')){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_METADATA_CONFLICT');return review();
   }
   if(!pilotExact){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_METADATA_MISSING');return review();
   }
  }
  // If a scoped read started the exact proof, require it to agree even
  // when JSM supplies complete metadata. No result from a failed check.
  if(!complete||prefetchedExact){
   const exact=prefetchedExact??await getExact();
   if(!exact.ok){console.warn('[CRM_PILOT] RECONCILIATION_EXACT_ISSUE_HTTP',exact.status);return review();}
   const exactRow=obj(await exact.json()),exactFields=obj(exactRow?.fields);
   const exactProject=obj(exactFields?.project),exactIssueType=obj(exactFields?.issuetype);
   const exactRequestType=obj(obj(exactFields?.customfield_10010)?.requestType);
   if(!exactRow||exactRow.key!==row.key||exactRow.id!==row.id||exactFields?.summary!==expected.summary||exactProject?.key!=='DEV'||exactProject?.id!=='10000'||exactIssueType?.id!=='10001'||!exactRequestType||!valid(exactRequestType.id)||!valid(exactRequestType.serviceDeskId)||(exactRequestType.issueTypeId!=='10001'&&exactRequestType.issueTypeId!==10001)){
    console.warn('[CRM_PILOT] RECONCILIATION_EXACT_ISSUE_REJECTED');return review();
   }
   // An exact immutable-ID proof can also supply the first snapshot of a
   // later bracketed transition read, within this same scoped request.
   // Missing/unknown state is not reusable; the ordinary detail read remains.
   if(snapshotRequested){
    const status=obj(exactFields?.status),updated=exactFields?.updated;
    if(typeof status?.id==='string'&&/^\d{1,20}$/.test(status.id)&&typeof updated==='string'&&updated.length<=64&&Number.isFinite(Date.parse(updated))){
     const state=queueState('DEV',status.id);
     if(state!=='UNKNOWN')record=Object.freeze({key:row.key,category:'lead',state,updated:new Date(updated).toISOString()});
    }
   }
   console.info('[CRM_PILOT] RECONCILIATION_EXACT_ISSUE_VERIFIED');
  }
  return {status:'CANDIDATE',issueKey:row.key,issueId:row.id,reference:expected.reference,...(record?{record}:{})};
 }catch{console.warn('[CRM_PILOT] RECONCILIATION_FAILED');return review();}
}
