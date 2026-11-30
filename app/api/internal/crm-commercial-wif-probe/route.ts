// Temporary owner-authorized protected Auth-only probe; no receiver or Jira.
import {createCommercialCrmCredential} from '../../../../lib/commercial-crm-wif';
import {decodePrivateOperatorRegistry} from '../../../../lib/crm-protocol/operator-policy.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const LOOKUP='https://identitytoolkit.googleapis.com/v1/projects/nixinx-crm/accounts:lookup';
const UNTIL=Date.parse('2026-12-02T00:00:00Z');
const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'};
const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers});
function allowed(request:Request,post:boolean){
 const host=process.env.VERCEL_URL;
 return process.env.VERCEL==='1'&&process.env.VERCEL_ENV==='production'&&Date.now()<UNTIL&&
  typeof host==='string'&&/^nixinx-[a-z0-9-]+-nixinx-projects\.vercel\.app$/.test(host)&&
  request.headers.get('host')===host&&new URL(request.url).hostname===host&&
  (!post||(request.headers.get('origin')==='https://'+host&&request.headers.get('x-nx-crm-probe')==='run-once'))&&
  process.env.FIRESTORE_EMULATOR_HOST===undefined&&process.env.FIREBASE_AUTH_EMULATOR_HOST===undefined&&
  [undefined,'false'].includes(process.env.JIRA_INTEGRATION_ENABLED)&&[undefined,'false'].includes(process.env.CRM_RECEIVER_AUTH_ENABLED);
}

export async function GET(request:Request){
 return allowed(request,false)?reply(200,{status:'READY'}):reply(404,{status:'NOT_FOUND'});
}
export async function POST(request:Request){
 if(!allowed(request,true))return reply(404,{status:'NOT_FOUND'});
 try{
  const active=decodePrivateOperatorRegistry(process.env.CRM_OPERATOR_REGISTRY_JSON).filter(x=>x.active);
  if(active.length!==1)throw Error('REGISTRY_SCOPE');
  const operator=active[0];
  // Local-only explicit probe authorization: no process.env mutation, no receiver mounted.
  const credential=createCommercialCrmCredential({enabled:true,env:{VERCEL:process.env.VERCEL,VERCEL_ENV:process.env.VERCEL_ENV,CRM_RECEIVER_AUTH_ENABLED:'true'}});
  // Use the same IAM permission without registering a Firebase Admin app.
  // https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/projects.accounts/lookup
  const token=await credential.getAccessToken();
  const response=await fetch(LOOKUP,{method:'POST',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify({localId:[operator.uid]}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('LOOKUP');
  const data=await response.json();
  if(!Array.isArray(data?.users)||data.users.length!==1)throw Error('IDENTITY');
  const user=data.users[0];
  if(!user||user.localId!==operator.uid||(user.disabled!==undefined&&user.disabled!==false)||user.emailVerified!==true||user.tenantId!==undefined||!Array.isArray(user.providerUserInfo))throw Error('IDENTITY');
  const links=user.providerUserInfo.filter((p:unknown)=>p&&typeof p==='object'&&'providerId' in p&&p.providerId==='google.com');
  if(links.length!==1||links[0].rawId!==operator.subject||(links[0].federatedId!==undefined&&links[0].federatedId!==operator.subject))throw Error('IDENTITY');
  return reply(200,{status:'PASS',identity:'COMERCIAL_AUTH_ONLY_VERIFIED'});
 }catch{return reply(503,{status:'NOT_VERIFIED'});}
}
