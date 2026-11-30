// Server-only candidate. No route, data store or source authorization policy mounted.
import 'server-only';
import {createCommercialCrmCredential} from './commercial-crm-wif';
import {createCommercialCrmVerifiers} from './commercial-crm-identity';
import {createPrivateOperatorRegistryReader} from './private-operator-registry';
import {canReadCommercialOperation,canConsiderCommercialSource,type ReadOperation,type ApprovedOperator} from './crm-protocol/operator-policy.mjs';
import type {Source} from './commercial-case-intake';

type Identity=NonNullable<Awaited<ReturnType<ReturnType<typeof createCommercialCrmVerifiers>['verifyOperatorProof']>>>;
type Data=Readonly<FirebaseFirestore.DocumentData>;
type OriginalPolicy=(input:{identity:Identity;operation:ReadOperation;key:string;source:Source;data:Data})=>Promise<boolean>;

// Construct once per trusted server runtime, beginRequest once per HTTP request.
// The original source policy remains a mandatory, separately approved dependency.
export function createCommercialCrmAuthorization({enabled,privacyVerified,authorizeOriginalSource}:{enabled:boolean;privacyVerified:boolean;authorizeOriginalSource:OriginalPolicy}){
 if(enabled!==true||privacyVerified!==true||typeof authorizeOriginalSource!=='function')throw Error('CRM_RECEIVER_AUTH_DISABLED');
 const credential=createCommercialCrmCredential({enabled});
 const verifiers=createCommercialCrmVerifiers({enabled,credential});
 const readRegistry=createPrivateOperatorRegistryReader({enabled});
 return {
  beginRequest(){
   let snapshot:Promise<readonly ApprovedOperator[]>|undefined;
   let verified:Identity|null=null,attempted=false;
   // Only the independently verified identity from this request is eligible.
   async function verifyOperatorProof(proof:string){
    if(attempted)return null;
    attempted=true;
    const identity=await verifiers.verifyOperatorProof(proof);
    verified=identity?Object.freeze({...identity}):null;
    return verified;
   }
   async function loadCommercialOperators(){
    if(!verified)throw Error('CRM_OPERATOR_NOT_VERIFIED');
    return snapshot??=readRegistry();
   }
   async function authorizeCaseOperation({identity,operation,key}:{identity:Identity;operation:ReadOperation;key:string}){
    if(!verified||identity!==verified||!['case.read','case.transitions.read'].includes(operation))return false;
    try{return canReadCommercialOperation({verifiedIdentity:identity,approvedOperators:await loadCommercialOperators(),enabled:true,operation,key});}catch{return false;}
   }
   async function authorizeSource(identity:Identity,source:Source,data:Data,operation:ReadOperation){
    if(!verified||identity!==verified||!source||!data)return false;
    const key=data.jiraCase?.issueKey;
    if(typeof key!=='string'||!/^DEV-[1-9][0-9]{0,19}$/.test(key))return false;
    try{
     if(!canConsiderCommercialSource({verifiedIdentity:identity,approvedOperators:await loadCommercialOperators(),enabled:true,operation,category:source.kind,...(operation==='queue.read'?{}:{key})}))return false;
     return await authorizeOriginalSource({identity,operation,key,source,data})===true;
    }catch{return false;}
   }
   return {
    verifyWorkloadProof:verifiers.verifyWorkloadProof,
    verifyOperatorProof,loadCommercialOperators,authorizeCaseOperation,
    authorizeQueueSource:(identity:Identity,source:Source,data:Data)=>authorizeSource(identity,source,data,'queue.read'),
    authorizeCaseRead:(identity:Identity,source:Source,data:Data)=>authorizeSource(identity,source,data,'case.read'),
    authorizeTransitionRead:(identity:Identity,source:Source,data:Data)=>authorizeSource(identity,source,data,'case.transitions.read')
   };
  }
 };
}
