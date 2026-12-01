// Owner-authorized synthetic-only pilot. No unscoped production route.
import {getLeadApp} from '../../../../../lib/firebase-admin';
import {isApprovedPilotWriteScope} from '../../../../../lib/crm-protocol/pilot-write-policy.mjs';
import {createCommercialCrmReceiver} from '../../../../../lib/commercial-crm-receiver';
export const runtime='nodejs';
export const dynamic='force-dynamic';
let cached:ReturnType<typeof createCommercialCrmReceiver>|undefined;
const unavailable=()=>Response.json({status:'UNAVAILABLE'},{status:503,headers:{'Cache-Control':'no-store, private'}});
export async function POST(request:Request){
 const match=/^(DEV-[1-9][0-9]{0,19}):([A-Za-z0-9]{20})$/.exec(process.env.CRM_PILOT_CASE??'');
 if(!match||process.env.CRM_RECEIVER_AUTH_ENABLED!=='true'||process.env.JIRA_INTEGRATION_ENABLED!=='true'||process.env.VERCEL_ENV!=='production'){
  // Fixed booleans only: do not log configuration values, keys, tokens or IDs.
  console.warn('[CRM_PILOT] RECEIVER_GATE_CLOSED',JSON.stringify({
   scopeValid:!!match,
   receiverEnabled:process.env.CRM_RECEIVER_AUTH_ENABLED==='true',
   jiraEnabled:process.env.JIRA_INTEGRATION_ENABLED==='true',
   production:process.env.VERCEL_ENV==='production'
  }));
  return unavailable();
 }
 if(request.url!=='https://nixinx.com/api/internal/crm/queue'){console.warn('[CRM_PILOT] RECEIVER_URL_MISMATCH');return unavailable();}
 try{
  const initStarted=performance.now(),alreadyInitialized=!!cached;
  const app=getLeadApp();
  if(!app){console.warn('[CRM_PILOT] ORIGINAL_APP_UNAVAILABLE');return unavailable();}
  cached??=createCommercialCrmReceiver({app,enabled:true,privacyVerified:false,sourceEvidenceVerified:false,transportVerified:true,pilot:{key:match[1],sourceId:match[2]},authorizePilotWrite:async()=>isApprovedPilotWriteScope(process.env.CRM_PILOT_CASE)});
  console.info('[CRM_TIMING]',alreadyInitialized?'RECEIVER_INIT_REUSE':'RECEIVER_INIT_NEW',Math.round(performance.now()-initStarted));
  const response=await cached(request);
  console.info('[CRM_PILOT] RECEIVER_RESULT',response.status);
  return response;
 }catch{console.warn('[CRM_PILOT] RECEIVER_INIT_FAILED');return unavailable();}
}
