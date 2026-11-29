// UX-03: unmounted, read-only reconciliation evidence. No link writes or retries.
// Caller must authorize the operator and source before invoking this adapter.
import {describeCommercialCase,type Source} from './commercial-case-intake';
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
  if(!res.ok)return review();
  const page=obj(await res.json());
  if(!page||page.isLast!==true||!Array.isArray(page.issues)||page.issues.length!==1||page.nextPageToken!==undefined)return review();
  const row=obj(page.issues[0]),fields=obj(row?.fields);
  const project=obj(fields?.project),issueType=obj(fields?.issuetype);
  const requestType=obj(obj(fields?.customfield_10010)?.requestType);
  if(!row||typeof row.key!=='string'||!/^DEV-[1-9][0-9]{0,19}$/.test(row.key)||!id(row.id)||fields?.summary!==expected.summary||project?.key!=='DEV'||project?.id!=='10000'||issueType?.id!=='10001'||!requestType||String(requestType.id)!=='1'||String(requestType.serviceDeskId)!=='1'||String(requestType.issueTypeId)!=='10001')return review();
  const jsm=await send(base+'/rest/servicedeskapi/request/'+encodeURIComponent(row.key),{method:'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!jsm.ok)return review();
  const actual=obj(await jsm.json());
  if(!actual||actual.issueKey!==row.key||String(actual.issueId)!==row.id)return review();
  // Require positive evidence from at least one representation; reject disagreement,
  // malformed nested metadata, or any conflicting supplied value.
  function agrees(direct:string,nested:string):boolean{
   const flat=actual![direct],raw=actual![nested],nestedValue=obj(raw)?.id;
   const valid=(v:unknown)=>v==='1'||v===1;
   if(flat!==undefined&&!valid(flat))return false;
   if(raw!==undefined&&!valid(nestedValue))return false;
   return valid(flat)||valid(nestedValue);
  }
  if(!agrees('serviceDeskId','serviceDesk')||!agrees('requestTypeId','requestType'))return review();
  return {status:'CANDIDATE',issueKey:row.key,issueId:row.id,reference:expected.reference};
 }catch{return review();}
}
