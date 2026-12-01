// Unmounted UX-03 protocol candidate. No network, signing, token mint, route or grant.
// Receiver dependencies MUST be trusted Comercial-owned verifiers/store, not request values.
import {createHash,randomUUID} from 'node:crypto';
import {canReadCommercialOperation} from './operator-policy.mjs';

export const QUEUE_ENDPOINT='https://nixinx.com/api/internal/crm/queue';
export const WORKLOAD_SUBJECT='111101632702108899366'; // CRM runtime service-account uniqueId, owner readback.
const OP='queue.read', WINDOW=60, SKEW=5;
const sha256=v=>createHash('sha256').update(v,'utf8').digest('hex');
const validToken=v=>typeof v==='string'&&v.length>0&&v.length<=16384&&/^[A-Za-z0-9._~+\/=-]+$/.test(v);
const validCursor=v=>v===null||(typeof v==='string'&&v.length>0&&v.length<=4096&&!/[\r\n\x00]/.test(v));
const validTime=v=>Number.isSafeInteger(v)&&v>0;
const validId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
const exactKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const nowSeconds=()=>Math.floor(Date.now()/1000);

const caseOps=new Set(['case.read','case.transitions.read','workspace.case.read','workspace.transitions.read']);
const workspaceOps=new Map([['workspace.case.read','case.read'],['workspace.transitions.read','case.transitions.read']]);
const validKey=v=>typeof v==='string'&&/^DEV-[1-9][0-9]{0,19}$/.test(v);
function validCaseEnvelope(e){
 return exactKeys(e,['version','operation','requestId','issuedAt','key','operatorProof'])&&e.version===1&&caseOps.has(e.operation)&&validId(e.requestId)&&validTime(e.issuedAt)&&validKey(e.key)&&validToken(e.operatorProof);
}
function validEnvelope(e){
 return exactKeys(e,['version','operation','requestId','issuedAt','cursor','operatorProof'])&&e.version===1&&e.operation===OP&&validId(e.requestId)&&validTime(e.issuedAt)&&validCursor(e.cursor)&&validToken(e.operatorProof);
}
export function audienceFor(e){
 if(!validEnvelope(e)&&!validCaseEnvelope(e)&&!validTransitionEnvelope(e))throw Error('CRM_INVALID_ENVELOPE');
 // Canonical, ordered fields. Bind the workload proof to this exact operation,
 // destination, nonce, time, cursor and exact operator token, not a team-wide audience.
 const digest=sha256(JSON.stringify(['POST',QUEUE_ENDPOINT,e.version,e.operation,e.requestId,e.issuedAt,e.operation===OP?e.cursor:e.operation===transitionOp?[e.key,e.transitionId,e.expectedState,e.expectedUpdated]:e.key,sha256(e.operatorProof)]));
 return QUEUE_ENDPOINT+'#sha256='+digest;
}
export function buildQueueRequest({operatorProof,cursor=null,issuedAt=nowSeconds(),requestId=randomUUID()}={}){
 const envelope=Object.freeze({version:1,operation:OP,requestId,issuedAt,cursor,operatorProof});
 return Object.freeze({method:'POST',endpoint:QUEUE_ENDPOINT,audience:audienceFor(envelope),envelope});
}
export function buildCaseRequest({operatorProof,key,operation,issuedAt=nowSeconds(),requestId=randomUUID()}={}){
 const envelope=Object.freeze({version:1,operation,requestId,issuedAt,key,operatorProof});
 if(!validCaseEnvelope(envelope))throw Error('CRM_INVALID_ENVELOPE');
 return Object.freeze({method:'POST',endpoint:QUEUE_ENDPOINT,audience:audienceFor(envelope),envelope});
}
async function authorizeRequest({enabled,envelope,workloadProof,verifyWorkloadProof,verifyOperatorProof,loadCommercialOperators,reserveOnce,ownsCursor,authorizeCaseOperation,pilotWorkspaceKey,now=nowSeconds()}={},isCase=false){
 if(enabled!==true||!(isCase?validCaseEnvelope(envelope):validEnvelope(envelope))||!validToken(workloadProof)||!validTime(now)||
   typeof verifyWorkloadProof!=='function'||typeof verifyOperatorProof!=='function'||typeof loadCommercialOperators!=='function'||typeof reserveOnce!=='function'||
   now-envelope.issuedAt>WINDOW||envelope.issuedAt-now>SKEW) return null;
 try{
  const audience=audienceFor(envelope);
  // Injected verifier MUST use official Google signature validation with this exact audience.
  const w=await verifyWorkloadProof({token:workloadProof,audience});
  if(!w||!['accounts.google.com','https://accounts.google.com'].includes(w.iss)||w.sub!==WORKLOAD_SUBJECT||w.aud!==audience||
    !validTime(w.iat)||!validTime(w.exp)||w.exp<=now||w.exp<=w.iat||now-w.iat>WINDOW||w.iat-now>SKEW||w.iat<envelope.issuedAt-SKEW) return null;
  // Independently verified CRM Firebase project/UID/Google subject, current provider and revocation.
  // No role, email or forwarded identity asserted by the caller is accepted.
  const identity=await verifyOperatorProof(envelope.operatorProof);
  const context={verifiedIdentity:identity,approvedOperators:await loadCommercialOperators(),enabled:true};
  const workspaceOperation=isCase?workspaceOps.get(envelope.operation):undefined;
  if(workspaceOperation&&(pilotWorkspaceKey!==envelope.key||!canReadCommercialOperation({...context,operation:OP})))return null;
  const caseOperation=workspaceOperation??envelope.operation;
  if(!canReadCommercialOperation({...context,operation:isCase?caseOperation:OP,...(isCase?{key:envelope.key}:{})}))return null;
  if(isCase){
   if(typeof authorizeCaseOperation!=='function')return null;
   // Transition metadata includes the case record: both permissions are necessary.
   if(await authorizeCaseOperation({identity,operation:'case.read',key:envelope.key})!==true)return null;
   if(caseOperation==='case.transitions.read'&&await authorizeCaseOperation({identity,operation:caseOperation,key:envelope.key})!==true)return null;
  }
  if(!isCase&&envelope.cursor!==null&&(typeof ownsCursor!=='function'||await ownsCursor({identity,cursor:envelope.cursor})!==true))return null;
  // Must be durable and atomic across instances, unique by workload + requestId,
  // kept beyond the full acceptance window. No in-memory production replay store.
  if(await reserveOnce({workloadSubject:WORKLOAD_SUBJECT,requestId:envelope.requestId,expiresAt:envelope.issuedAt+WINDOW+SKEW+1})!==true)return null;
  return Object.freeze(isCase?{identity,key:envelope.key,operation:envelope.operation}:{identity,cursor:envelope.cursor,operation:OP});
 }catch{return null;}
}

export const authorizeQueueRequest=options=>authorizeRequest(options,false);
export const authorizeCaseRequest=options=>authorizeRequest(options,true);


// Unmounted write protocol. A separate explicit write policy is mandatory.
// Do not interpret a read capability as write authorization.
const transitionOp='case.transition.execute';
const states=new Set(['OPEN','IN_PROGRESS','WAITING','ESCALATED','DONE']);
function validTransitionEnvelope(e){
 return exactKeys(e,['version','operation','requestId','issuedAt','key','operatorProof','transitionId','expectedState','expectedUpdated'])&&e.version===1&&e.operation===transitionOp&&validId(e.requestId)&&validTime(e.issuedAt)&&validKey(e.key)&&validToken(e.operatorProof)&&typeof e.transitionId==='string'&&/^[1-9][0-9]{0,19}$/.test(e.transitionId)&&states.has(e.expectedState)&&typeof e.expectedUpdated==='string'&&e.expectedUpdated.length===24&&Number.isFinite(Date.parse(e.expectedUpdated))&&new Date(e.expectedUpdated).toISOString()===e.expectedUpdated;
}
export function buildTransitionRequest({operatorProof,key,transitionId,expectedState,expectedUpdated,issuedAt=nowSeconds(),requestId=randomUUID()}={}){
 const envelope=Object.freeze({version:1,operation:transitionOp,requestId,issuedAt,key,operatorProof,transitionId,expectedState,expectedUpdated});
 if(!validTransitionEnvelope(envelope))throw Error('CRM_INVALID_ENVELOPE');
 return Object.freeze({method:'POST',endpoint:QUEUE_ENDPOINT,audience:audienceFor(envelope),envelope});
}
export async function authorizeTransitionRequest({enabled,envelope,workloadProof,verifyWorkloadProof,verifyOperatorProof,loadCommercialOperators,reserveOnce,authorizeTransitionWrite,now=nowSeconds()}={}){
 if(enabled!==true||!validTransitionEnvelope(envelope)||!validToken(workloadProof)||!validTime(now)||now-envelope.issuedAt>WINDOW||envelope.issuedAt-now>SKEW||[verifyWorkloadProof,verifyOperatorProof,loadCommercialOperators,reserveOnce,authorizeTransitionWrite].some(f=>typeof f!=='function'))return null;
 try{
  const audience=audienceFor(envelope),w=await verifyWorkloadProof({token:workloadProof,audience});
  if(!w||!['accounts.google.com','https://accounts.google.com'].includes(w.iss)||w.sub!==WORKLOAD_SUBJECT||w.aud!==audience||!validTime(w.iat)||!validTime(w.exp)||w.exp<=now||w.exp<=w.iat||now-w.iat>WINDOW||w.iat-now>SKEW||w.iat<envelope.issuedAt-SKEW)return null;
  const identity=await verifyOperatorProof(envelope.operatorProof);
  const context={verifiedIdentity:identity,approvedOperators:await loadCommercialOperators(),enabled:true,key:envelope.key};
  if(!canReadCommercialOperation({...context,operation:'case.read'})||!canReadCommercialOperation({...context,operation:'case.transitions.read'}))return null;
  const intent=Object.freeze({identity,key:envelope.key,operation:transitionOp,transitionId:envelope.transitionId,expectedState:envelope.expectedState,expectedUpdated:envelope.expectedUpdated});
  if(await authorizeTransitionWrite(intent)!==true)return null;
  if(await reserveOnce({workloadSubject:WORKLOAD_SUBJECT,requestId:envelope.requestId,expiresAt:envelope.issuedAt+WINDOW+SKEW+1})!==true)return null;
  return intent;
 }catch{return null;}
}
