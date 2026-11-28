// UX-03: private operator queue adapter; NOT mounted or authorized by this module.
export type QueueState='OPEN'|'IN_PROGRESS'|'WAITING'|'ESCALATED'|'DONE'|'UNKNOWN';
export type QueueItem={key:string;summary:string;state:QueueState;originalStatus:string;updated:string};
export type QueuePage={items:QueueItem[];nextPageToken?:string};
type Config={enabled:boolean;projectKey:string;authorization:string};
const site='https://nixinx.atlassian.net';
function object(v:unknown):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('JIRA_INVALID_RESPONSE');
 return v as Record<string,unknown>;
}
export function queueState(name:string):QueueState{
 switch(name.trim().toLowerCase()){
  case 'abierta':case 'open':return 'OPEN';
  case 'en curso':case 'in progress':return 'IN_PROGRESS';
  case 'esperando por el cliente':case 'waiting for customer':return 'WAITING';
  case 'escalated':case 'escalada':return 'ESCALATED';
  case 'finalizada':case 'closed':case 'resolved':case 'done':return 'DONE';
  default:return 'UNKNOWN';
 }
}
export async function readCommercialQueue(config:Config,token?:string,send:typeof fetch=fetch):Promise<QueuePage>{
 // Must be called only after a separate server-side commercial operator authorization check.
 if(!config.enabled||!/^[A-Z][A-Z0-9]{1,19}$/.test(config.projectKey)||!config.authorization||config.authorization.length>8192||/[\r\n]/.test(config.authorization)||! /^(Basic|Bearer) [^\s]+$/.test(config.authorization))throw Error('JIRA_NOT_CONFIGURED');
 if(token!==undefined&&(typeof token!=='string'||!token.length||token.length>4096||/[\r\n]/.test(token)))throw Error('JIRA_INVALID_CURSOR');
 const response=await send(site+'/rest/api/3/search/jql',{method:'POST',headers:{Authorization:config.authorization,Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({jql:'project = '+config.projectKey+' ORDER BY updated DESC, key DESC',fields:['summary','status','updated','project'],maxResults:25,...(token?{nextPageToken:token}:{})}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)}).catch(()=>{throw Error('JIRA_UNAVAILABLE');});
 if(!response.ok)throw Error(response.status===429?'JIRA_RATE_LIMITED':response.status===401||response.status===403?'JIRA_ACCESS_DENIED':'JIRA_UNAVAILABLE');
 const raw=object(await response.json().catch(()=>{throw Error('JIRA_INVALID_RESPONSE');}));
 if(!Array.isArray(raw.issues)||raw.issues.length>25||typeof raw.isLast!=='boolean')throw Error('JIRA_INVALID_RESPONSE');
 const items=raw.issues.map(issue=>{
  const row=object(issue),fields=object(row.fields),project=object(fields.project),status=object(fields.status);
  if(project.key!==config.projectKey||typeof row.key!=='string'||!new RegExp('^'+config.projectKey+'-[1-9][0-9]*$').test(row.key)||typeof fields.summary!=='string'||fields.summary.length>255||typeof status.name!=='string'||status.name.length>128||typeof fields.updated!=='string'||!Number.isFinite(Date.parse(fields.updated)))throw Error('JIRA_INVALID_RESPONSE');
  return {key:row.key,summary:fields.summary,state:queueState(status.name),originalStatus:status.name,updated:fields.updated};
 });
 if(raw.isLast)return {items};
 if(typeof raw.nextPageToken!=='string'||!raw.nextPageToken.length||raw.nextPageToken.length>4096||/[\r\n]/.test(raw.nextPageToken)||raw.nextPageToken===token)throw Error('JIRA_INVALID_RESPONSE');
 return {items,nextPageToken:raw.nextPageToken};
}
