// Owner-authorized synthetic-only pilot. No unscoped production route.
import {getLeadApp} from '../../../../../lib/firebase-admin';
import {createCommercialCrmReceiver} from '../../../../../lib/commercial-crm-receiver';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let cached:ReturnType<typeof createCommercialCrmReceiver>|undefined;
const unavailable=()=>Response.json({status:'UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store, private'}});
export async function POST(request:Request){
 const match=/^(DEV-[1-9][0-9]{0,19}):([A-Za-z0-9]{20})$/.exec(process.env.CRM_PILOT_CASE??'');
 if(!match||process.env.CRM_RECEIVER_AUTH_ENABLED!=='true'||process.env.JIRA_INTEGRATION_ENABLED!=='true'||process.env.VERCEL_ENV!=='production'||request.url!=='https://nixinx.com/api/internal/crm/queue')return unavailable();
 try{
  const app=getLeadApp();
  if(!app)return unavailable();
  cached??=createCommercialCrmReceiver({app,enabled:true,privacyVerified:false,sourceEvidenceVerified:false,transportVerified:true,pilot:{key:match[1],sourceId:match[2]}});
  return await cached(request);
 }catch{return unavailable();}
}
