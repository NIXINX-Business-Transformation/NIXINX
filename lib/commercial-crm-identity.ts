// Server-only, unmounted. Credential must come from an independently scoped,
// approved Comercial workload, not the CRM runtime or the default Comercial app.
import 'server-only';
import {OAuth2Client} from 'google-auth-library';
import {getApps,initializeApp,type Credential} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';

const PROJECT='nixinx-crm', APP='nixinx-comercial-crm-verifier';
const ISSUER='https://securetoken.google.com/nixinx-crm';
const GOOGLE='https://accounts.google.com';
const AUDIENCE=/^https:\/\/nixinx\.com\/api\/internal\/crm\/queue#sha256=[a-f0-9]{64}$/;
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=16384&&/^[A-Za-z0-9._~+\/=-]+$/.test(v);
type Env=Record<string,string|undefined>;
export function createCommercialCrmVerifiers({enabled,credential,env=process.env}:{enabled:boolean;credential:Credential;env?:Env}){
 if(enabled!==true||env.VERCEL!=='1'||env.VERCEL_ENV!=='production'||env.CRM_RECEIVER_AUTH_ENABLED!=='true'||env.FIREBASE_AUTH_EMULATOR_HOST!==undefined||!credential||typeof credential.getAccessToken!=='function')throw Error('CRM_RECEIVER_AUTH_DISABLED');
 const google=new OAuth2Client();
 let auth:ReturnType<typeof getAuth>|undefined;
 function crmAuth(){
  if(auth)return auth;
  if(getApps().some(a=>a.name===APP))throw Error('CRM_RECEIVER_APP_CONFLICT');
  auth=getAuth(initializeApp({projectId:PROJECT,credential},APP));
  return auth;
 }
 return {
  async verifyWorkloadProof({token:proof,audience}:{token:string;audience:string}){
   if(!token(proof)||typeof audience!=='string'||!AUDIENCE.test(audience))return null;
   try{
    const ticket=await google.verifyIdToken({idToken:proof,audience});
    const p=ticket.getPayload();
    // Protocol independently checks exact service-account subject, audience,
    // freshness and request binding. Never return arbitrary payload fields.
    if(!p||p.aud!==audience||!['accounts.google.com',GOOGLE].includes(p.iss)||typeof p.sub!=='string'||!Number.isSafeInteger(p.iat)||!Number.isSafeInteger(p.exp))return null;
    return {iss:p.iss,sub:p.sub,aud:p.aud,iat:p.iat,exp:p.exp};
   }catch{return null;}
  },
  async verifyOperatorProof(proof:string){
   if(!token(proof))return null;
   try{
    const a=crmAuth(),decoded=await a.verifyIdToken(proof,true);
    if(decoded.aud!==PROJECT||decoded.iss!==ISSUER||typeof decoded.uid!=='string'||!decoded.uid.length||decoded.uid.length>128||decoded.sub!==decoded.uid||decoded.firebase?.sign_in_provider!=='google.com'||decoded.firebase.tenant!==undefined||decoded.email_verified!==true)return null;
    const googleIds=decoded.firebase.identities?.['google.com'];
    if(!Array.isArray(googleIds)||googleIds.length!==1||typeof googleIds[0]!=='string'||!/^[0-9]{1,255}$/.test(googleIds[0]))return null;
    const user=await a.getUser(decoded.uid);
    const links=user.providerData.filter(x=>x.providerId==='google.com');
    if(user.uid!==decoded.uid||user.disabled||user.emailVerified!==true||links.length!==1||links[0].uid!==googleIds[0])return null;
    // No forwarded role or email. Receiver checks its own explicit operator registry.
    return {projectId:PROJECT,uid:decoded.uid,issuer:GOOGLE,subject:googleIds[0]};
   }catch{return null;}
  }
 };
}
