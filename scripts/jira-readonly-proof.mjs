import {pathToFileURL} from 'node:url';

// Temporary production-build proof only. Never expose an endpoint or a token.
// Run once per diagnostic deployment, then remove the build hook.
const cloud='550cce4c-1445-4d1a-bcdf-91128478241a';
const gateway='https://api.atlassian.com/ex/jira/'+cloud;
const scopes=['read:jira-work','write:issue:jira','write:issue.property:jira','read:request:jira-service-management','write:request:jira-service-management','read:user:jira'];
const credential=v=>typeof v==='string'&&v.length>0&&v.length<=16384&&!/\s/.test(v);
const outcome=(stage,status)=>({stage,status});
const validObject=v=>v&&typeof v==='object'&&!Array.isArray(v);
export async function probe(env,send=fetch){
 if(env.VERCEL!=='1'||env.VERCEL_ENV!=='production')return outcome('SKIP','NON_PRODUCTION');
 if(env.JIRA_INTEGRATION_ENABLED!=='false'||env.JIRA_CLOUD_ID!==cloud||env.JIRA_PROJECT_KEY!=='DEV'||env.JIRA_SERVICE_DESK_ID!=='1'||env.JIRA_REQUEST_TYPE_ID!=='1'||!credential(env.JIRA_CLIENT_ID)||!credential(env.JIRA_CLIENT_SECRET))return outcome('CONFIG','FAIL');
 let stage='OAUTH';
 const request=async(url,opts)=>{
  const r=await send(url,{...opts,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!r.ok)return {failure:outcome(stage,'HTTP_'+(Number.isInteger(r.status)&&r.status>=400&&r.status<=599?r.status:'OTHER'))};
  return {data:await r.json()};
 };
 try{
  const t=await request('https://auth.atlassian.com/oauth/token',{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',client_id:env.JIRA_CLIENT_ID,client_secret:env.JIRA_CLIENT_SECRET})});
  if(t.failure)return t.failure;
  const r=t.data;
  if(!validObject(r)||typeof r.access_token!=='string'||r.access_token.length<1||r.access_token.length>16377||!/^[A-Za-z0-9._~+\/=-]+$/.test(r.access_token)||typeof r.token_type!=='string'||r.token_type.toLowerCase()!=='bearer'||!Number.isSafeInteger(r.expires_in)||r.expires_in<=60||r.expires_in>3600)return outcome(stage,'INVALID_RESPONSE');
  stage='SCOPES';
  if(typeof r.scope!=='string'||r.scope.length>1024)return outcome(stage,'INVALID_RESPONSE');
  const received=new Set(r.scope.trim().split(/\s+/));
  if(received.size!==scopes.length||scopes.some(s=>!received.has(s)))return outcome(stage,'MISMATCH');
  const headers={Authorization:'Bearer '+r.access_token,Accept:'application/json'};
  stage='DEV1';
  const issue=await request(gateway+'/rest/api/3/issue/DEV-1?fields=status,project,issuetype,customfield_10010',{method:'GET',headers});
  if(issue.failure)return issue.failure;
  if(issue.data?.key!=='DEV-1'||String(issue.data?.id)!=='10002'||issue.data?.fields?.project?.key!=='DEV'||String(issue.data?.fields?.project?.id)!=='10000'||issue.data?.fields?.status?.id!=='10000'||String(issue.data?.fields?.issuetype?.id)!=='10001')return outcome(stage,'INVALID_RESPONSE');
  stage='REQUEST_TYPE';
  const type=issue.data?.fields?.customfield_10010?.requestType;
  if(String(type?.id)!=='1'||String(type?.serviceDeskId)!=='1'||String(type?.issueTypeId)!=='10001')return outcome(stage,'MISMATCH');
  stage='TRANSITIONS';
  const transitions=await request(gateway+'/rest/api/3/issue/DEV-1/transitions?expand=transitions.fields',{method:'GET',headers});
  if(transitions.failure)return transitions.failure;
  if(!Array.isArray(transitions.data?.transitions)||!transitions.data.transitions.some(t=>t?.id==='61'&&t?.isAvailable!==false))return outcome(stage,'EXPECTED_TRANSITION_UNAVAILABLE');
  stage='JSM_READ';
  const jsm=await request(gateway+'/rest/servicedeskapi/request/DEV-1',{method:'GET',headers});
  if(jsm.failure)return jsm.failure;
  if(jsm.data?.issueKey!=='DEV-1')return outcome(stage,'ISSUE_KEY_MISMATCH');
  if(String(jsm.data?.issueId)!=='10002')return outcome(stage,'ISSUE_ID_MISMATCH');
  // The same-token Jira custom field above is authoritative for binding when JSM omits metadata.
  const desk=jsm.data.serviceDeskId??jsm.data.serviceDesk?.id;
  const requestType=jsm.data.requestTypeId??jsm.data.requestType?.id;
  if(desk!==undefined&&desk!==null&&String(desk)!=='1')return outcome(stage,'DESK_MISMATCH');
  if(requestType!==undefined&&requestType!==null&&String(requestType)!=='1')return outcome(stage,'TYPE_MISMATCH');
  return outcome('COMPLETE','PASS');
 }catch{return outcome(stage,'FAILED');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const result=await probe(process.env);
 // Only fixed diagnostic codes. Never log responses, credentials, scopes or customer content.
 console.log('NX_JIRA_READONLY_PROOF_V1 '+result.stage+' '+result.status);
 // Probe failure must not interrupt the existing commercial site build. Integration stays disabled.
}
