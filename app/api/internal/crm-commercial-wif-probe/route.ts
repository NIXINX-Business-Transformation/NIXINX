// Temporary owner-authorized protected Auth-only probe; no receiver or Jira.
import {getApps,initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {createCommercialCrmCredential} from '../../../../lib/commercial-crm-wif';
import {decodePrivateOperatorRegistry} from '../../../../lib/crm-protocol/operator-policy.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const PROJECT='nixinx-crm', APP='crm-temporary-commercial-wif-probe';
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
  const app=getApps().find(a=>a.name===APP)??initializeApp({projectId:PROJECT,credential},APP);
  if(app.options.projectId!==PROJECT)throw Error('PROJECT');
  const user=await getAuth(app).getUser(operator.uid);
  const links=user.providerData.filter(p=>p.providerId==='google.com');
  if(user.uid!==operator.uid||user.disabled||user.emailVerified!==true||links.length!==1||links[0].uid!==operator.subject)throw Error('IDENTITY');
  return reply(200,{status:'PASS',identity:'COMERCIAL_AUTH_ONLY_VERIFIED'});
 }catch{return reply(503,{status:'NOT_VERIFIED'});}
}
