// UX-03: unmounted, read-only reconciliation evidence. No link writes or retries.
// Caller must authorize the operator and source before invoking this adapter.
import {describeCommercialCase,matchesCommercialRequestMetadata,type Source} from './commercial-case-intake';
import type {Config} from './commercial-request-queue';
const cloud='550cce4c-1445-4d1a-bcdf-91128478241a';
const base='https://api.atlassian.com/ex/jira/'+cloud;
type Evidence={status:'CANDIDATE';issueKey:string;issueId:string;reference:string}|{status:'REVIEW'};
const review=():Evidence=>({status:'REVIEW'});
function obj(x:unknown):Record<string,unknown>|undefined{
 return x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;
}
const id=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,19}$/.test(x);
export async function findCommercialCaseEvidence(config:Config,source:Source,send:typeof fetch=fetch):Promise<Evidence>{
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
  const jsm=await send(base+'/rest/servicedeskapi/request/'+encodeURIComponent(row.key)+'?expand=serviceDesk&expand=requestType',{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!jsm.ok){console.warn('[CRM_PILOT] RECONCILIATION_JSM_HTTP',jsm.status);return review();}
  const actual=obj(await jsm.json());
  if(!actual||actual.issueKey!==row.key||String(actual.issueId)!==row.id){console.warn('[CRM_PILOT] RECONCILIATION_JSM_ID_REJECTED');return review();}
  if(!matchesCommercialRequestMetadata(actual)){
   // Do not infer type from the Jira issue type or accept conflicting values.
   // If the point response omits metadata, obtain a second positive JSM
   // representation, bounded by the already verified exact source reference.
   const valid=(v:unknown)=>v==='1'||v===1;
   const missing=(flat:string,nested:string)=>actual[flat]===undefined&&actual[nested]===undefined;
   const consistent=(flat:string,nested:string)=>{
    const v=actual[flat],n=actual[nested];
    return (v===undefined||valid(v))&&(n===undefined||valid(obj(n)?.id));
   };
   const deskMissing=missing('serviceDeskId','serviceDesk'),typeMissing=missing('requestTypeId','requestType');
   if(!consistent('serviceDeskId','serviceDesk')||!consistent('requestTypeId','requestType')||(!deskMissing&&!typeMissing)){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_METADATA_CONFLICT');return review();
   }
   // This recovery is restricted to the configured synthetic pilot; no new
   // general-purpose search surface, and no fallback on explicit mismatch.
   const pilot=process.env.CRM_PILOT_CASE;
   if(source.collection!=='marketing_leads'||source.kind!=='lead'||pilot!==row.key+':'+source.id){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_METADATA_MISSING');return review();
   }
   const query=new URLSearchParams({serviceDeskId:'1',requestTypeId:'1',searchTerm:expected.reference,start:'0',limit:'2'});
   const extra=await send(base+'/rest/servicedeskapi/request?'+query,{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(!extra.ok){console.warn('[CRM_PILOT] RECONCILIATION_JSM_FILTER_HTTP',extra.status);return review();}
   const result=obj(await extra.json());
   if(!result||result.isLastPage!==true||result.start!==0||result.size!==1||!Array.isArray(result.values)||result.values.length!==1){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_FILTER_NOT_UNIQUE');return review();
   }
   const candidate=obj(result.values[0]);
   if(!candidate||candidate.issueKey!==row.key||String(candidate.issueId)!==row.id||!matchesCommercialRequestMetadata(candidate)){
    console.warn('[CRM_PILOT] RECONCILIATION_JSM_FILTER_EVIDENCE_REJECTED');return review();
   }
   console.info('[CRM_PILOT] RECONCILIATION_JSM_FILTER_VERIFIED');
  }
  return {status:'CANDIDATE',issueKey:row.key,issueId:row.id,reference:expected.reference};
 }catch{console.warn('[CRM_PILOT] RECONCILIATION_FAILED');return review();}
}
