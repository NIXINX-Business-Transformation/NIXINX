// UX-03: private operator queue adapter; NOT mounted or authorized by this module.
export type QueueState='OPEN'|'IN_PROGRESS'|'WAITING'|'ESCALATED'|'DONE'|'UNKNOWN';
export type QueueItem={key:string;summary:string;state:QueueState;originalStatus:string;statusId:string;updated:string};
export type QueuePage={items:QueueItem[];nextPageToken?:string};
export type Config={enabled:boolean;projectKey:string;cloudId:string;authorization:string};
const cloudId='550cce4c-1445-4d1a-bcdf-91128478241a';
const site='https://api.atlassian.com/ex/jira/'+cloudId;
function object(v:unknown):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('JIRA_INVALID_RESPONSE');
 return v as Record<string,unknown>;
}
// IDs verified against DEV/Question on 2026-11-28. Never infer completion from a translated label.
const devStates:Readonly<Record<string,QueueState>>=Object.freeze({'1':'OPEN','3':'IN_PROGRESS','10002':'WAITING','10001':'ESCALATED','10000':'DONE'});
export function queueState(projectKey:string,statusId:string):QueueState{
 return projectKey==='DEV'&&Object.prototype.hasOwnProperty.call(devStates,statusId)?devStates[statusId]:'UNKNOWN';
}
function validateConfig(config:Config):void{
 if(!config.enabled||config.projectKey!=='DEV'||config.cloudId!==cloudId||!config.authorization||config.authorization.length>16384||/[\r\n]/.test(config.authorization)||! /^Bearer [A-Za-z0-9._~+\/=-]+$/.test(config.authorization))throw Error('JIRA_NOT_CONFIGURED');
}
export async function readCommercialQueue(config:Config,token?:string,send:typeof fetch=fetch,pilotKey?:string):Promise<QueuePage>{
 // Must be called only after a separate server-side commercial operator authorization check.
 validateConfig(config);
 if(pilotKey!==undefined&&(!/^DEV-[1-9][0-9]{0,19}$/.test(pilotKey)||token!==undefined))throw Error('JIRA_INVALID_PILOT_SCOPE');
 if(token!==undefined&&(typeof token!=='string'||!token.length||token.length>4096||/[\r\n]/.test(token)))throw Error('JIRA_INVALID_CURSOR');
 const response=await send(site+'/rest/api/3/search/jql',{method:'POST',headers:{Authorization:config.authorization,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({jql:'project = '+config.projectKey+(pilotKey?' AND key = '+pilotKey:'')+' ORDER BY updated DESC, key DESC',fields:['summary','status','updated','project'],maxResults:25,...(token?{nextPageToken:token}:{})}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error('JIRA_UNAVAILABLE');});
 if(!response.ok)throw Error(response.status===429?'JIRA_RATE_LIMITED':response.status===401||response.status===403?'JIRA_ACCESS_DENIED':'JIRA_UNAVAILABLE');
 const raw=object(await response.json().catch(()=>{throw Error('JIRA_INVALID_RESPONSE');}));
 if(!Array.isArray(raw.issues)||raw.issues.length>25||typeof raw.isLast!=='boolean')throw Error('JIRA_INVALID_RESPONSE');
 const items=raw.issues.map(issue=>{
  const row=object(issue),fields=object(row.fields),project=object(fields.project),status=object(fields.status);
  if(project.key!==config.projectKey||typeof row.key!=='string'||!new RegExp('^'+config.projectKey+'-[1-9][0-9]*$').test(row.key)||typeof fields.summary!=='string'||fields.summary.length>255||typeof status.id!=='string'||!/^\d{1,20}$/.test(status.id)||typeof status.name!=='string'||status.name.length>128||typeof fields.updated!=='string'||!Number.isFinite(Date.parse(fields.updated)))throw Error('JIRA_INVALID_RESPONSE');
  return {key:row.key,summary:fields.summary,state:queueState(config.projectKey,status.id),originalStatus:status.name,statusId:status.id,updated:fields.updated};
 });
 if(pilotKey&&(items.some(row=>row.key!==pilotKey)||!raw.isLast))throw Error('JIRA_INVALID_PILOT_SCOPE');
 if(raw.isLast)return {items};
 if(typeof raw.nextPageToken!=='string'||!raw.nextPageToken.length||raw.nextPageToken.length>4096||/[\r\n]/.test(raw.nextPageToken)||raw.nextPageToken===token)throw Error('JIRA_INVALID_RESPONSE');
 return {items,nextPageToken:raw.nextPageToken};
}

// Read-only workflow metadata for an already authorized operator; no transition execution.
export type QueueTransition={id:string;name:string;targetStatusId:string;targetState:QueueState;hasScreen:boolean;requiredFields:string[];resolutionOptions:{id:string;name:string}[];resolutionSetAllowed:boolean};
export async function readCommercialTransitions(config:Config,key:string,send:typeof fetch=fetch):Promise<QueueTransition[]>{
 validateConfig(config);
 if(typeof key!=='string'||key.length>64||!new RegExp('^'+config.projectKey+'-[1-9][0-9]*$').test(key))throw Error('JIRA_INVALID_ISSUE_KEY');
 return readTransitionMetadata(config,key,send);
}
// Server-owned immutable ID from a verified binding, never a browser field.
export async function readCommercialTransitionsById(config:Config,issueId:string,send:typeof fetch=fetch):Promise<QueueTransition[]>{
 validateConfig(config);
 if(typeof issueId!=='string'||! /^[1-9][0-9]{0,19}$/.test(issueId))throw Error('JIRA_INVALID_ISSUE_ID');
 return readTransitionMetadata(config,issueId,send);
}
async function readTransitionMetadata(config:Config,key:string,send:typeof fetch):Promise<QueueTransition[]>{
 const response=await send(site+'/rest/api/3/issue/'+encodeURIComponent(key)+'/transitions?expand=transitions.fields',{method:'GET',headers:{Authorization:config.authorization,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error('JIRA_UNAVAILABLE');});
 if(!response.ok)throw Error(response.status===429?'JIRA_RATE_LIMITED':response.status===401||response.status===403?'JIRA_ACCESS_DENIED':'JIRA_UNAVAILABLE');
 const raw=object(await response.json().catch(()=>{throw Error('JIRA_INVALID_RESPONSE');}));
 if(!Array.isArray(raw.transitions)||raw.transitions.length>100)throw Error('JIRA_INVALID_RESPONSE');
 const seen=new Set<string>();
 return raw.transitions.map(value=>{
  const row=object(value),target=object(row.to);
  if(typeof row.id!=='string'||!/^\d{1,20}$/.test(row.id)||seen.has(row.id)||typeof row.name!=='string'||!row.name.length||row.name.length>128||typeof target.id!=='string'||!/^\d{1,20}$/.test(target.id)||typeof row.hasScreen!=='boolean'||(row.isAvailable!==undefined&&typeof row.isAvailable!=='boolean'))throw Error('JIRA_INVALID_RESPONSE');
  seen.add(row.id);
  const fields=object(row.fields??{}),requiredFields:string[]=[];
  if(Object.keys(fields).length>100)throw Error('JIRA_INVALID_RESPONSE');
  for(const [id,value] of Object.entries(fields)){
   const field=object(value);
   if(!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(id)||typeof field.required!=='boolean')throw Error('JIRA_INVALID_RESPONSE');
   if(field.required)requiredFields.push(id);
  }
  // Never treat a screen with absent metadata as a screen-free transition.
  if(row.hasScreen&&row.fields===undefined)throw Error('JIRA_INVALID_RESPONSE');
  const resolutionOptions:{id:string;name:string}[]=[];
  let resolutionSetAllowed=false;
  if(fields.resolution!==undefined){
   const field=object(fields.resolution);
   resolutionSetAllowed=Array.isArray(field.operations)&&field.operations.includes('set');
   if(!Array.isArray(field.allowedValues)||field.allowedValues.length>100)throw Error('JIRA_INVALID_RESPONSE');
   for(const value of field.allowedValues){
    const opt=object(value);
    if(typeof opt.id!=='string'||!/^\d{1,20}$/.test(opt.id)||typeof opt.name!=='string'||!opt.name.length||opt.name.length>128||resolutionOptions.some(x=>x.id===opt.id))throw Error('JIRA_INVALID_RESPONSE');
    resolutionOptions.push({id:opt.id,name:opt.name});
   }
   if(field.required&&!resolutionOptions.length)throw Error('JIRA_INVALID_RESPONSE');
  }
  return {available:row.isAvailable!==false,item:{id:row.id,name:row.name,targetStatusId:target.id,targetState:queueState(config.projectKey,target.id),hasScreen:row.hasScreen,requiredFields,resolutionOptions,resolutionSetAllowed}};
 }).filter(x=>x.available).map(x=>x.item);
}

// Read the exact, independently authorized case by immutable issue ID. Do not
// return raw Jira names, descriptions, comments, source IDs, or customer data.
export async function readCommercialCaseDetail(config:Config,binding:Readonly<{key:string;issueId:string;reference:string;category:string}>,send:typeof fetch=fetch,expectedResolutionId?:string){
 validateConfig(config);
 if(!binding||!/^DEV-[1-9][0-9]{0,19}$/.test(binding.key)||!/^[1-9][0-9]{0,19}$/.test(binding.issueId)||!/^NXCASE-V1-[a-f0-9]{64}$/.test(binding.reference)||!['lead','support','claim','cancellation'].includes(binding.category))throw Error('JIRA_INVALID_BINDING');
 const response=await send(site+'/rest/api/3/issue/'+encodeURIComponent(binding.issueId)+'?fields=summary,status,updated,project,issuetype,customfield_10010'+(expectedResolutionId!==undefined?',resolution':''),{method:'GET',headers:{Authorization:config.authorization,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error('JIRA_UNAVAILABLE');});
 if(!response.ok)throw Error('JIRA_UNAVAILABLE');
 const row=object(await response.json().catch(()=>{throw Error('JIRA_INVALID_RESPONSE');})),fields=object(row.fields),project=object(fields.project),type=object(fields.issuetype),status=object(fields.status),request=object(object(fields.customfield_10010).requestType);
 if(row.id!==binding.issueId||row.key!==binding.key||project.key!=='DEV'||project.id!=='10000'||type.id!=='10001'||String(request.id)!=='1'||String(request.serviceDeskId)!=='1'||String(request.issueTypeId)!=='10001'||fields.summary!=='NIXINX '+binding.category+' '+binding.reference||typeof status.id!=='string'||!/^\d{1,20}$/.test(status.id)||typeof fields.updated!=='string'||fields.updated.length>64||!Number.isFinite(Date.parse(fields.updated)))throw Error('JIRA_INVALID_RESPONSE');
 if(expectedResolutionId!==undefined&&(expectedResolutionId!=='10000'||object(fields.resolution).id!==expectedResolutionId))throw Error('JIRA_RESOLUTION_READBACK_MISMATCH');
 return Object.freeze({key:binding.key,category:binding.category,state:queueState('DEV',status.id),updated:new Date(fields.updated).toISOString()});
}


// Unmounted candidate only. The caller must independently authorize the write
// operation and current original source; a read grant is never a write grant.
// Jira remains the workflow authority. No automatic retry after a POST.
type TransitionBinding=Parameters<typeof readCommercialCaseDetail>[1];
type TransitionIntent=Readonly<{transitionId:string;expectedState:QueueState;expectedUpdated:string;expectedTargetState?:QueueState;expectedResolutionId?:string}>;
type TransitionResult={status:'APPLIED';record:Awaited<ReturnType<typeof readCommercialCaseDetail>>}|{status:'DENIED'|'STALE'|'UNAVAILABLE'|'REVIEW'};
export async function executeCommercialTransitionCandidate(config:Config,binding:TransitionBinding,intent:TransitionIntent,authorizeWrite:()=>Promise<boolean>,send:typeof fetch=fetch,reserveWrite?:()=>Promise<boolean>):Promise<TransitionResult>{
 let submitted=false;
 try{
  validateConfig(config);
  if(typeof authorizeWrite!=='function'||!intent||typeof intent.transitionId!=='string'||! /^[1-9][0-9]{0,19}$/.test(intent.transitionId)||!['OPEN','IN_PROGRESS','WAITING','ESCALATED','DONE'].includes(intent.expectedState)||typeof intent.expectedUpdated!=='string'||!Number.isFinite(Date.parse(intent.expectedUpdated)))return {status:'DENIED'};
  const closing=intent.expectedResolutionId!==undefined;
  if(closing&&(binding.key!=='DEV-2'||binding.category!=='lead'||intent.transitionId!=='21'||intent.expectedState!=='IN_PROGRESS'||intent.expectedTargetState!=='DONE'||intent.expectedResolutionId!=='10000'))return {status:'DENIED'};
  if(await authorizeWrite()!==true)return {status:'DENIED'};
  const record=await readCommercialCaseDetail(config,binding,send);
  if(record.state!==intent.expectedState||record.updated!==intent.expectedUpdated)return {status:'STALE'};
  const transitions=await readCommercialTransitionsById(config,binding.issueId,send);
  const selected=transitions.find(row=>row.id===intent.transitionId);
  if(!selected||selected.targetState==='UNKNOWN'||selected.targetState===record.state||(intent.expectedTargetState!==undefined&&selected.targetState!==intent.expectedTargetState))return {status:'DENIED'};
  if(closing){
   if(!selected.hasScreen||selected.requiredFields.length!==1||selected.requiredFields[0]!=='resolution'||!selected.resolutionSetAllowed||!selected.resolutionOptions.some(row=>row.id===intent.expectedResolutionId&&row.name==='Listo'))return {status:'DENIED'};
  }else if(selected.hasScreen||selected.requiredFields.length)return {status:'DENIED'};
  const current=await readCommercialCaseDetail(config,binding,send);
  if(current.state!==record.state||current.updated!==record.updated)return {status:'STALE'};
  if(await authorizeWrite()!==true)return {status:'DENIED'};
  if(reserveWrite){
   if(await reserveWrite()!==true)return {status:'REVIEW'};
   // Reservation may commit after the pilot cutoff. Never submit without a fresh authorization.
   if(await authorizeWrite()!==true)return {status:'DENIED'};
  }
  submitted=true;
  const response=await send(site+'/rest/api/3/issue/'+encodeURIComponent(binding.issueId)+'/transitions',{method:'POST',headers:{Authorization:config.authorization,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({transition:{id:selected.id},...(closing?{fields:{resolution:{id:intent.expectedResolutionId}}}:{})}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(response.status!==204)return {status:'REVIEW'};
  const after=await readCommercialCaseDetail(config,binding,send,intent.expectedResolutionId);
  return after.state===selected.targetState&&after.updated!==current.updated?{status:'APPLIED',record:after}:{status:'REVIEW'};
 }catch{return {status:submitted?'REVIEW':'UNAVAILABLE'};}
}
