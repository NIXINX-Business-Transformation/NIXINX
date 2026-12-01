import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTransitionRequest,authorizeTransitionRequest,audienceFor,WORKLOAD_SUBJECT,authorizeCaseRequest} from '../lib/crm-protocol/commercial-queue-protocol.mjs';
const now=1796087480;
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'123'};
const input={operatorProof:'fixture.token',key:'DEV-2',transitionId:'11',expectedState:'OPEN',expectedUpdated:'2026-11-30T23:07:04.355Z',issuedAt:now,requestId:'ed4ede3e-c034-4d08-994d-bde75f7588a1'};
const built=buildTransitionRequest(input);
const registry=[{...identity,active:true,role:'commercial-operator',readOperations:['case.read','case.transitions.read'],readSourceCategories:['lead']}];
function deps(){const calls=[];const options={enabled:true,envelope:built.envelope,workloadProof:'fixture.workload',now,verifyWorkloadProof:async({audience})=>({iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:audience===built.audience?audience:'invalid',iat:now,exp:now+60}),verifyOperatorProof:async()=>identity,loadCommercialOperators:async()=>registry,authorizeTransitionWrite:async i=>{calls.push('write-policy');return i.key==='DEV-2'&&i.transitionId==='11'},reserveOnce:async()=>{calls.push('nonce');return true}};return {calls,options}}
test('write proof binds every mutation field, read-only authorizer rejects write envelope',async()=>{
 for(const patch of [{key:'DEV-3'},{transitionId:'21'},{expectedState:'DONE'},{expectedUpdated:'2026-11-30T23:08:04.355Z'}]){
  const e={...built.envelope,...patch};assert.notEqual(audienceFor(e),built.audience);
  const f=deps();assert.equal(await authorizeTransitionRequest({...f.options,envelope:e}),null);assert.deepEqual(f.calls,[]);
 }
 const f=deps();assert.equal(await authorizeCaseRequest(f.options),null);
 assert.throws(()=>buildTransitionRequest({...input,expectedUpdated:'2026-11-30'}));
});
test('separate write policy and durable nonce are required; read grants alone deny',async()=>{
 const f=deps();const v=await authorizeTransitionRequest(f.options);assert.equal(v.operation,'case.transition.execute');assert.equal(v.transitionId,'11');assert.deepEqual(f.calls,['write-policy','nonce']);
 for(const change of [{authorizeTransitionWrite:undefined},{authorizeTransitionWrite:async()=>false},{loadCommercialOperators:async()=>[{...registry[0],readOperations:['case.read']}]},{enabled:false},{now:now+61}]){
  const f=deps();assert.equal(await authorizeTransitionRequest({...f.options,...change}),null);assert.deepEqual(f.calls,[]);
 }
 const replay=deps();assert.equal(await authorizeTransitionRequest({...replay.options,reserveOnce:async()=>false}),null);
});
