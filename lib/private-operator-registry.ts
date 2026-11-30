// Candidate only. No mounted route or production configuration.
import 'server-only';
import {decodePrivateOperatorRegistry} from './crm-protocol/operator-policy.mjs';

// Proposed shared Secret name; no variable is created by this module.
// The composition must pass the existing feature gate and verify workload,
// source, privacy and revocation independently. No local/preview fallback.
export function createPrivateOperatorRegistryReader({enabled}:{enabled:boolean}){
 return async()=>{
  if(enabled!==true||process.env.VERCEL!=='1'||process.env.VERCEL_ENV!=='production')throw Error('CRM_OPERATOR_REGISTRY_DISABLED');
  return decodePrivateOperatorRegistry(process.env.CRM_OPERATOR_REGISTRY_JSON);
 };
}
