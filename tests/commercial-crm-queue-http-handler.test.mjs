import test from 'node:test';
import assert from 'node:assert/strict';
import {createCrmQueueHttpHandler} from '../lib/commercial-crm-queue-http-handler.mjs';
import {buildQueueRequest,buildCaseRequest,buildTransitionRequest,QUEUE_ENDPOINT,WORKLOAD_SUBJECT} from '../lib/crm-protocol/commercial-queue-protocol.mjs';
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'1234'};
const req=buildQueueRequest({operatorProof:'fixture.operator'}),now=req.envelope.issuedAt;
const row={key:'DEV-42',summary:'NIXINX support NXCASE-V1-'+'a'.repeat(64),statusId:'1',state:'OPEN',updated:'2026-11-29T12:00:00Z'};
const makeRequest=(url=QUEUE_ENDPOINT,extra={},body=JSON.stringify(req.envelope))=>new Request(url,{method:'POST',headers:{Authorization:'Bearer fixture.workload','Content-Type':'application/json',...extra},body});
function fixture(){
 let reads=0;const seen=new Set();
 const deps={verifyWorkloadProof:async({token,audience})=>{assert.equal(token,'fixture.workload');assert.equal(audience,req.audience);return {iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:audience,iat:now,exp:now+3600}},verifyOperatorProof:async()=>identity,loadCommercialOperators:async()=>[{...identity,active:true,role:'commercial-operator',readOperations:['queue.read','case.read','case.transitions.read']}],reserveOnce:async({requestId})=>{if(seen.has(requestId))return false;seen.add(requestId);return true},ownsCursor:async()=>false,getJiraConfig:async()=>({fixture:true}),readQueue:async()=>{reads++;return {items:[row]}},resolveAuthorizedBinding:async()=>true,issueCursor:async()=> 'opaque'};
 return {deps,reads:()=>reads,handler:createCrmQueueHttpHandler({enabled:true,privacyVerified:true,deps})};
}
test('authorized fixed POST passes existing receiver and no-store; replay denied',async()=>{
 const f=fixture();const r=await f.handler(makeRequest());assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.deepEqual(await r.json(),{status:'OK',page:{items:[{...row,updated:'2026-11-29T12:00:00.000Z'}]}});assert.equal((await f.handler(makeRequest())).status,403);assert.equal(f.reads(),1);
});
test('disabled, privacy pending and wrong route never read Jira',async()=>{
 const f=fixture();for(const args of [{enabled:false,privacyVerified:true},{enabled:true,privacyVerified:false}])assert.equal((await createCrmQueueHttpHandler({...args,deps:f.deps})(makeRequest())).status,503);
 assert.equal((await f.handler(makeRequest(QUEUE_ENDPOINT+'?q=bad'))).status,404);assert.equal(f.reads(),0);
});
test('rejects browser-origin requests, missing proof, compression, malformed and oversized body',async()=>{
 const f=fixture();for(const request of [makeRequest(QUEUE_ENDPOINT,{Origin:'https://nixinx.com'}),makeRequest(QUEUE_ENDPOINT,{Authorization:''}),makeRequest(QUEUE_ENDPOINT,{'Content-Encoding':'gzip'}),makeRequest(QUEUE_ENDPOINT,{},'{'),makeRequest(QUEUE_ENDPOINT,{},'x'.repeat(24577)),makeRequest(QUEUE_ENDPOINT,{'Content-Length':'1'})])assert.ok([400,403].includes((await f.handler(request)).status));
 assert.equal(f.reads(),0);
});

test('incomplete body has a receiver-owned deadline even when cancellation never settles',{timeout:10000},async()=>{
 const f=fixture();let cancelled=0,verifications=0,reservations=0;
 f.deps.verifyWorkloadProof=async()=>{verifications++;throw Error('must not verify');};
 f.deps.verifyOperatorProof=async()=>{verifications++;throw Error('must not verify');};
 f.deps.reserveOnce=async()=>{reservations++;return false;};
 const stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('{'));},cancel(){cancelled++;return new Promise(()=>{});}});
 const request=new Request(QUEUE_ENDPOINT,{method:'POST',headers:{Authorization:'Bearer fixture.workload','Content-Type':'application/json'},body:stream,duplex:'half'});
 const start=performance.now();const response=await f.handler(request);
 assert.equal(response.status,400);assert.deepEqual(await response.json(),{status:'INVALID_REQUEST'});
 assert.ok(performance.now()-start<9500);assert.equal(cancelled,1);assert.equal(request.body.locked,false);
 assert.equal(verifications,0);assert.equal(reservations,0);assert.equal(f.reads(),0);
});

const detail={key:'DEV-42',category:'support',state:'OPEN',updated:'2026-11-29T12:00:00Z'};
function caseFixture(operation='case.read'){
 const f=fixture(),q=buildCaseRequest({operatorProof:'fixture.operator',key:detail.key,operation});
 let reads=0;
 f.deps.verifyWorkloadProof=async()=>({iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:q.audience,iat:q.envelope.issuedAt,exp:q.envelope.issuedAt+3600});
 f.deps.authorizeCaseOperation=async args=>(args.operation==='case.read'||args.operation===operation)&&args.key===detail.key&&args.identity.uid===identity.uid;
 f.deps.readCase=async args=>{reads++;assert.deepEqual(args,{identity,key:detail.key,operation});return {status:'OK',record:detail,...(operation==='case.transitions.read'?{transitions:[{id:'21',targetState:'DONE',requiresInput:true}]}:{})}};
 return {...f,q,caseReads:()=>reads,request:(e=q.envelope)=>makeRequest(QUEUE_ENDPOINT,{},JSON.stringify(e))};
}
test('case transport independently authorizes exact operation and key, and rejects replay',async()=>{
 for(const op of ['case.read','case.transitions.read']){
  const f=caseFixture(op),r=await f.handler(f.request());assert.equal(r.status,200);
  const result=await r.json();assert.equal(result.record.key,detail.key);assert.equal(result.record.updated,'2026-11-29T12:00:00.000Z');
  assert.equal('transitions' in result,op==='case.transitions.read');
  assert.equal((await f.handler(f.request())).status,403);assert.equal(f.caseReads(),1);assert.equal(f.reads(),0);
 }
});
test('case transport denies changed key/operation, write, extra source fields and missing operation grant',async()=>{
 const f=caseFixture();
 for(const e of [{...f.q.envelope,key:'DEV-43'},{...f.q.envelope,operation:'case.transitions.read'},{...f.q.envelope,operation:'case.transition.execute'},{...f.q.envelope,issueId:'123'}])assert.equal((await f.handler(f.request(e))).status,403);
 f.deps.authorizeCaseOperation=async()=>false;
 assert.equal((await f.handler(f.request())).status,403);assert.equal(f.caseReads(),0);assert.equal(f.reads(),0);
});
test('case response rejects leakage or mismatched case',async()=>{
 for(const record of [{...detail,key:'DEV-43'},{...detail,description:'private'}]){
  const f=caseFixture();f.deps.readCase=async()=>({status:'OK',record});
  const r=await f.handler(f.request());assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'UNAVAILABLE'});
 }
});

 test('consultation category is wire-compatible, not a source authorization',async()=>{
 const {projectCaseResponse}=await import('../lib/crm-protocol/commercial-case-response.mjs');
 const record={key:'DEV-42',category:'consultation',state:'OPEN',updated:'2026-11-29T12:00:00Z'};
 for(const operation of ['case.read','case.transitions.read']){
 const result=projectCaseResponse({status:'OK',record,...(operation==='case.transitions.read'?{transitions:[]}:{})},{key:record.key,operation});
 assert.equal(result.record.category,'consultation');
 }
 });


test('transition request requires both permissions before reservation and source reads',async()=>{
 for(const grant of ['case.read','case.transitions.read']){
  const f=caseFixture('case.transitions.read');let reservations=0;
  f.deps.authorizeCaseOperation=async args=>args.operation===grant;
  f.deps.reserveOnce=async()=>{reservations++;return true};
  assert.equal((await f.handler(f.request())).status,403);
  assert.equal(reservations,0);assert.equal(f.caseReads(),0);assert.equal(f.reads(),0);
 }
});

 test('case registry denies before reservation or read even if additional policy allows',async()=>{
  for(const grants of [['queue.read'],['case.read'],['case.transitions.read']]){
   const f=caseFixture('case.transitions.read');let reservations=0;
   f.deps.loadCommercialOperators=async()=>[{...identity,active:true,role:'commercial-operator',readOperations:grants}];
   f.deps.authorizeCaseOperation=async()=>true;
   f.deps.reserveOnce=async()=>{reservations++;return true};
   assert.equal((await f.handler(f.request())).status,403);assert.equal(reservations,0);assert.equal(f.caseReads(),0);
  }
 });


test('transition dispatch requires explicit write policy, denies replay, and projects result',async()=>{
 const q=buildTransitionRequest({operatorProof:'fixture.operator',key:detail.key,transitionId:'11',expectedState:'OPEN',expectedUpdated:'2026-11-29T12:00:00.000Z'});
 const f=fixture();let writes=0;
 f.deps.verifyWorkloadProof=async({audience})=>({iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:audience===q.audience?audience:'invalid',iat:q.envelope.issuedAt,exp:q.envelope.issuedAt+60});
 const request=()=>makeRequest(QUEUE_ENDPOINT,{},JSON.stringify(q.envelope));
 assert.equal((await f.handler(request())).status,403);
 f.deps.authorizeTransitionWrite=async()=>false;
 f.deps.executeTransition=async()=>{writes++;return {status:'APPLIED',record:{...detail,state:'IN_PROGRESS',updated:'2026-11-29T12:01:00.000Z'}}};
 assert.equal((await f.handler(request())).status,403);assert.equal(writes,0);
 f.deps.authorizeTransitionWrite=async intent=>intent.identity===identity&&intent.key===detail.key&&intent.transitionId==='11';
 const r=await f.handler(request());assert.equal(r.status,200);assert.equal((await r.json()).status,'APPLIED');assert.equal(writes,1);
 assert.equal((await f.handler(request())).status,403);assert.equal(writes,1);
});
test('uncertain or malformed write response yields REVIEW, without retry',async()=>{
 for(const result of [null,{status:'APPLIED',record:{...detail,key:'DEV-99'}},{status:'APPLIED',record:{...detail,state:'OPEN'}},{status:'APPLIED',record:{...detail,secret:'private'}}]){
  const f=fixture(),q=buildTransitionRequest({operatorProof:'fixture.operator',key:detail.key,transitionId:'11',expectedState:'OPEN',expectedUpdated:'2026-11-29T12:00:00.000Z'});
  f.deps.verifyWorkloadProof=async()=>({iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:q.audience,iat:q.envelope.issuedAt,exp:q.envelope.issuedAt+60});
  f.deps.authorizeTransitionWrite=async()=>true;let writes=0;
  f.deps.executeTransition=async()=>{writes++;if(result===null)throw Error('uncertain');return result;};
  const r=await f.handler(makeRequest(QUEUE_ENDPOINT,{},JSON.stringify(q.envelope)));assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'REVIEW'});assert.equal(writes,1);
 }
});

test('scoped workspace read uses one verified identity and nonce, queue membership before case lookup',async()=>{
 for(const op of ['workspace.case.read','workspace.transitions.read'])for(const scenario of ['ok','no-scope','no-queue-grant','no-case-grant','missing-member','replay']){
  const f=fixture(),q=buildCaseRequest({operatorProof:'fixture.operator',key:detail.key,operation:op});let verify=0,nonce=0,cases=0;
  f.deps.verifyWorkloadProof=async({audience})=>{assert.equal(audience,q.audience);return {iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:audience,iat:q.envelope.issuedAt,exp:q.envelope.issuedAt+3600};};
  f.deps.verifyOperatorProof=async()=>{verify++;return identity;};
  f.deps.loadCommercialOperators=async()=>[{...identity,active:true,role:'commercial-operator',readOperations:scenario==='no-queue-grant'?['case.read','case.transitions.read']:scenario==='no-case-grant'?['queue.read']:['queue.read','case.read','case.transitions.read']}];
  const reserve=f.deps.reserveOnce;f.deps.reserveOnce=async input=>{nonce++;return reserve(input);};
  f.deps.authorizeCaseOperation=async x=>x.identity===identity&&x.key===detail.key;
  if(scenario==='missing-member')f.deps.resolveAuthorizedBinding=async()=>false;
  f.deps.readCase=async x=>{cases++;assert.equal(f.reads(),1);assert.deepEqual(x,{identity,key:detail.key,operation:op==='workspace.transitions.read'?'case.transitions.read':'case.read'});return {status:'OK',record:detail,...(op==='workspace.transitions.read'?{transitions:[]}: {})};};
  const handler=createCrmQueueHttpHandler({enabled:true,privacyVerified:true,deps:f.deps,pilotWorkspaceKey:scenario==='no-scope'?undefined:detail.key});
  const send=()=>handler(makeRequest(QUEUE_ENDPOINT,{},JSON.stringify(q.envelope)));
  const result=await send();const ok=['ok','replay'].includes(scenario);assert.equal(result.status,ok?200:403);
  assert.equal(cases,ok?1:0);assert.equal(verify,scenario==='no-scope'?0:1);assert.equal(nonce,['ok','replay','missing-member'].includes(scenario)?1:0);
  if(ok){const body=await result.json();assert.equal(body.page.items[0].key,detail.key);assert.equal(body.detail.record.key,detail.key);}
  if(scenario==='replay'){assert.equal((await send()).status,403);assert.equal(cases,1);}
 }
});
