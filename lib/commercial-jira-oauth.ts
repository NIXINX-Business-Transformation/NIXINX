import 'server-only';
import type {Config} from './commercial-request-queue';

// UX-03 server-side OAuth client. No route, UI, job or live write is mounted here.
const CLOUD_ID='550cce4c-1445-4d1a-bcdf-91128478241a';
const TOKEN_URL='https://auth.atlassian.com/oauth/token';
// Classic read, granular writes only. Never accept write:jira-work or delete scopes.
const SCOPES=["read:jira-work","write:issue:jira","write:issue.property:jira","read:request:jira-service-management","write:request:jira-service-management","read:user:jira"];
type Env=Record<string,string|undefined>;
type Cached={authorization:string;expiresAt:number};
function credential(value:string|undefined):value is string{
 return typeof value==='string'&&value.length>0&&value.length<=16384&&!/\s/.test(value);
}
export function createJiraOAuthProvider(env:Env,send:typeof fetch=fetch,now:()=>number=Date.now){
 let cache:Cached|undefined;
 let pending:Promise<Cached>|undefined;
 async function exchange(id:string,secret:string):Promise<Cached>{
  const started=now();
  const response=await send(TOKEN_URL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:new URLSearchParams({grant_type:'client_credentials',client_id:id,client_secret:secret}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)}).catch(()=>{throw Error('JIRA_OAUTH_UNAVAILABLE');});
  if(!response.ok)throw Error(response.status===429?'JIRA_OAUTH_RATE_LIMITED':response.status===400||response.status===401||response.status===403?'JIRA_OAUTH_DENIED':'JIRA_OAUTH_UNAVAILABLE');
  const raw:unknown=await response.json().catch(()=>{throw Error('JIRA_OAUTH_INVALID_RESPONSE');});
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('JIRA_OAUTH_INVALID_RESPONSE');
  const r=raw as Record<string,unknown>;
  if(typeof r.access_token!=='string'||r.access_token.length<1||r.access_token.length>16377||!/^[A-Za-z0-9._~+\/=-]+$/.test(r.access_token)||typeof r.token_type!=='string'||r.token_type.toLowerCase()!=='bearer'||typeof r.expires_in!=='number'||!Number.isSafeInteger(r.expires_in)||r.expires_in<=60||r.expires_in>3600||typeof r.scope!=='string'||r.scope.length>1024)throw Error('JIRA_OAUTH_INVALID_RESPONSE');
  const scopes=new Set(r.scope.trim().split(/\s+/));
  if(scopes.size!==SCOPES.length||SCOPES.some(s=>!scopes.has(s)))throw Error('JIRA_OAUTH_SCOPE_MISMATCH');
  const expiresAt=started+r.expires_in*1000-60000;
  if(expiresAt<=now())throw Error('JIRA_OAUTH_INVALID_RESPONSE');
  return {authorization:'Bearer '+r.access_token,expiresAt};
 }
 return async function getConfig():Promise<Config>{
  if(env.JIRA_INTEGRATION_ENABLED!=='true'||env.JIRA_CLOUD_ID!==CLOUD_ID||env.JIRA_PROJECT_KEY!=='DEV'||env.JIRA_SERVICE_DESK_ID!=='1'||env.JIRA_REQUEST_TYPE_ID!=='1'||!credential(env.JIRA_CLIENT_ID)||!credential(env.JIRA_CLIENT_SECRET))throw Error('JIRA_NOT_CONFIGURED');
  if(!cache||cache.expiresAt<=now()){
   if(!pending){pending=exchange(env.JIRA_CLIENT_ID,env.JIRA_CLIENT_SECRET).then(value=>{cache=value;return value;}).finally(()=>{pending=undefined;});}
   cache=await pending;
  }
  return {enabled:true,projectKey:'DEV',cloudId:CLOUD_ID,authorization:cache.authorization};
 };
}
// Only call after the separate commercial operator authorization gate. No credentials in client code.
export const getCommercialJiraConfig=createJiraOAuthProvider(process.env);
