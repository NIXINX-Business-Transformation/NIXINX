// Temporary, owner-authorized synthetic pilot only. Remove at cleanup.
// No new registry, credential or environment variable. Never a general grant.
import {createHash} from 'node:crypto';
import {canConsiderCommercialSource} from './operator-policy.mjs';
export const PILOT_WRITE_EXPIRES=Date.parse('2026-12-02T00:00:00Z');
// Pseudonymous binding to the existing individually approved operator.
const approvedPrincipal='af9d5cd794ef36ab0d9350ae44389b5d64e221e5df0fe2f245f3cac2ccfd50fd';
export function principalDigest(identity){
 if(!identity||[identity.projectId,identity.uid,identity.issuer,identity.subject].some(v=>typeof v!=='string'||!v.length))return null;
 return createHash('sha256').update(JSON.stringify([identity.projectId,identity.uid,identity.issuer,identity.subject])).digest('hex');
}
export function isApprovedPilotWriteScope(value,now=Date.now()){
 return Number.isFinite(now)&&now<PILOT_WRITE_EXPIRES&&value==='DEV-2:Esr6lv1PZcWFmBQb9eW6';
}
// Pure predicate for synthetic tests; only fixed approved digest used in runtime.
export function evaluatePilotWrite({scope,identity,operators,intent,now=Date.now()}={},principal){
 if(!isApprovedPilotWriteScope(scope,now)||!Array.isArray(operators)||operators.length!==1||!identity||principalDigest(identity)!==principal||!intent||intent.identity!==identity||intent.operation!=='case.transition.execute'||intent.key!=='DEV-2'||intent.transitionId!=='21'||intent.expectedState!=='IN_PROGRESS')return false;
 const context={verifiedIdentity:identity,approvedOperators:operators,enabled:true,key:intent.key,category:'lead'};
 return canConsiderCommercialSource({...context,operation:'case.read'})&&canConsiderCommercialSource({...context,operation:'case.transitions.read'});
}
export function canExecuteApprovedPilotWrite(context){return evaluatePilotWrite(context,approvedPrincipal);}
