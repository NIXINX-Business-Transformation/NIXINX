// Server-only, unmounted. Independent Comercial Auth-only WIF credential.
import 'server-only';
import {ExternalAccountClient} from 'google-auth-library';
import {getVercelOidcToken} from '@vercel/oidc';
import type {Credential} from 'firebase-admin/app';

const AUDIENCE='//iam.googleapis.com/projects/850582479083/locations/global/workloadIdentityPools/nixinx-commercial-crm-prod/providers/vercel-commercial-prod';
const IMPERSONATE='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/nixinx-commercial-crm-auth@nixinx-crm.iam.gserviceaccount.com:generateAccessToken';
const SCOPE='https://www.googleapis.com/auth/cloud-platform';
type Env=Record<string,string|undefined>;
const validToken=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=16384&&/^[A-Za-z0-9._~+\/=-]+$/.test(v);

export function createCommercialCrmCredential({enabled,env=process.env}:{enabled:boolean;env?:Env}):Credential{
 if(enabled!==true||env.VERCEL!=='1'||env.VERCEL_ENV!=='production'||env.CRM_RECEIVER_AUTH_ENABLED!=='true'||env.FIREBASE_AUTH_EMULATOR_HOST!==undefined)throw Error('CRM_RECEIVER_AUTH_DISABLED');
 const client=ExternalAccountClient.fromJSON({
  type:'external_account',audience:AUDIENCE,subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
  token_url:'https://sts.googleapis.com/v1/token',scopes:[SCOPE],service_account_impersonation_url:IMPERSONATE,
  subject_token_supplier:{async getSubjectToken(){
   const token=await getVercelOidcToken();
   if(!validToken(token))throw Error('CRM_RECEIVER_OIDC_INVALID');
   return token;
  }}
 });
 if(!client)throw Error('CRM_RECEIVER_WIF_CONFIG_INVALID');
 return {async getAccessToken(){
  try{
   const result=await client.getAccessToken();
   const expiry=client.credentials.expiry_date;
   const seconds=typeof expiry==='number'?Math.floor((expiry-Date.now())/1000):0;
   if(!validToken(result.token)||!Number.isSafeInteger(seconds)||seconds<=0)throw Error('CRM_RECEIVER_WIF_INVALID');
   return {access_token:result.token,expires_in:seconds};
  }catch{throw Error('CRM_RECEIVER_WIF_UNAVAILABLE');}
 }};
}
