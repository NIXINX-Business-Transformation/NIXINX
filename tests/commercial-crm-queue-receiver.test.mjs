import test from 'node:test';
import assert from 'node:assert/strict';
import {receiveCrmQueue} from '../lib/commercial-crm-queue-receiver.mjs';
import {buildQueueRequest,WORKLOAD_SUBJECT} from '../lib/crm-protocol/commercial-queue-protocol.mjs';
const now=1795946400,identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'1234'};
const requestId='12345678-1234-4123-8123-123456789abc';
const req=buildQueueRequest({operatorProof:'fixture.operator',issuedAt:now,requestId});
const ref='NXCASE-V1-'+'a'.repeat(64);
const row={key:'DEV-42',summary:'NIXINX support '+ref,statusId:'1',state:'OPEN',updated:'2026-11-29T12:00:00Z',originalStatus:'private',description:'private'};
function fixture(request=req){
 let calls=0,bindings=0;
 const deps={verifyWorkloadProof:async()=>({iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:request.audience,iat:now,exp:now+3600}),
 verifyOperatorProof:async()=>identity,loadCommercialOperators:async()=>[{...identity,active:true,role:'commercial-operator',readOperations:['queue.read']}],
 reserveOnce:async()=>true,ownsCursor:async()=>true,getJiraConfig:async()=>({fixture:true}),
 readQueue:async()=>{calls++;return {items:[row,{...row,key:'DEV-1',summary:'private synthetic'}],nextPageToken:'upstream'}},
 resolveAuthorizedBinding:async v=>{bindings++;assert.deepEqual(v,{identity,key:'DEV-42',reference:ref,category:'support'});return true},
 issueCursor:async v=>{assert.deepEqual(v,{identity,upstreamToken:'upstream'});return 'opaque-receiver-cursor'}};
 return {opts:{enabled:true,privacyVerified:true,envelope:request.envelope,workloadProof:'fixture.workload',deps,now},deps,calls:()=>calls,bindings:()=>bindings};
}
test('independently authorized receiver reuses queue, omits unrelated tickets and raw metadata',async()=>{
 const f=fixture(),r=await receiveCrmQueue(f.opts);
 assert.deepEqual(r,{status:'OK',page:{items:[{key:'DEV-42',summary:row.summary,state:'OPEN',statusId:'1',updated:'2026-11-29T12:00:00.000Z'}],nextPageToken:'opaque-receiver-cursor'}});
 assert.equal(f.calls(),1);assert.equal(f.bindings(),1);
});
test('disabled, privacy pending, wrong workload, absent operator, or replay never calls Jira',async()=>{
 for(const mode of ['disabled','privacy','workload','operator','replay']){
  const f=fixture();if(mode==='disabled')f.opts.enabled=false;if(mode==='privacy')f.opts.privacyVerified=false;if(mode==='workload')f.deps.verifyWorkloadProof=async()=>null;if(mode==='operator')f.deps.verifyOperatorProof=async()=>null;if(mode==='replay')f.deps.reserveOnce=async()=>false;
  assert.notEqual((await receiveCrmQueue(f.opts)).status,'OK');assert.equal(f.calls(),0);
 }
});
test('canonical summary is not authorization; missing source binding is filtered; resolver failure fails closed',async()=>{
 const f=fixture();f.deps.resolveAuthorizedBinding=async()=>false;
 assert.deepEqual((await receiveCrmQueue(f.opts)).page.items,[]);
 f.deps.resolveAuthorizedBinding=async()=>{throw Error('private')};assert.equal((await receiveCrmQueue(f.opts)).status,'UNAVAILABLE');
});
test('pagination requires owned cursor and independent resolution; upstream token never returned',async()=>{
 const q=buildQueueRequest({operatorProof:'fixture.operator',cursor:'old',issuedAt:now,requestId});
 const f=fixture(q);assert.equal((await receiveCrmQueue(f.opts)).status,'DENIED');assert.equal(f.calls(),0);
 f.deps.resolveCursor=async v=>{assert.deepEqual(v,{identity,cursor:'old'});return 'old-upstream'};
 f.deps.readQueue=async(c,t)=>{assert.equal(t,'old-upstream');return {items:[row],nextPageToken:'upstream'}};
 assert.equal((await receiveCrmQueue(f.opts)).status,'OK');
 f.deps.issueCursor=async()=> 'upstream';assert.equal((await receiveCrmQueue(f.opts)).status,'UNAVAILABLE');
});
test('malformed or duplicate rows and ambiguous cursors fail closed',async()=>{
 for(const items of [[row,row],[{...row,key:'OTHER-1'}],[{...row,state:'DONE'}]]){
  const f=fixture();f.deps.readQueue=async()=>({items});assert.equal((await receiveCrmQueue(f.opts)).status,'UNAVAILABLE');
 }
});

 test('role without queue.read cannot read Jira or reserve nonce',async()=>{
 for(const grants of [undefined,[],['case.read'],['queue.read','queue.read']]){
 const f=fixture();let reservations=0;f.deps.loadCommercialOperators=async()=>[{...identity,active:true,role:'commercial-operator',readOperations:grants}];f.deps.reserveOnce=async()=>{reservations++;return true};assert.equal((await receiveCrmQueue(f.opts)).status,'DENIED');assert.equal(f.calls(),0);assert.equal(f.bindings(),0);assert.equal(reservations,0);
 }
 });
