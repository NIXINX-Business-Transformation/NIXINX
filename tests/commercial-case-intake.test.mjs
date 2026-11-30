import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const source=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-case-intake.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const m={exports:{}};new Function('module','exports','require',source)(m,m.exports,createRequire(import.meta.url));
const {describeCommercialCase,submitCommercialCase}=m.exports;
const cfg={enabled:true,projectKey:'DEV',cloudId:'550cce4c-1445-4d1a-bcdf-91128478241a',authorization:'Bearer fixture'};
const src={collection:'commercial_support_requests',id:'a'.repeat(64),kind:'cancellation'};
function store(){let state;return {reserve:async()=>{if(state)return state.status==='LINKED'?state:{status:'REVIEW'};state={status:'REVIEW'};return {status:'RESERVED',attempt:'attempt-1'};},finalize:async(_s,_ref,_a,result)=>{state=result;}};}
test('stable correlation from persisted identity and no raw source id or PII in payload',()=>{
 const c=describeCommercialCase(src);assert.equal(c.reference,describeCommercialCase({...src,kind:'support'}).reference);
 assert.match(c.reference,/^NXCASE-V1-[a-f0-9]{64}$/);assert.ok(!JSON.stringify(c).includes(src.id));
 const l=describeCommercialCase({collection:'marketing_leads',id:'a'.repeat(20),kind:'lead'});
 const a=describeCommercialCase({collection:'marketing_assessment_notifications',id:'consultation-requested:NX-12345678',kind:'consultation'});
 assert.notEqual(l.reference,a.reference);assert.notEqual(l.reference,c.reference);
 for(const bad of [{...src,kind:'lead'},{...src,id:'../bad'},{collection:'marketing_assessment_notifications',id:'assessment-completed:NX-12345678',kind:'consultation'}])assert.throws(()=>describeCommercialCase(bad),/INVALID_CASE_SOURCE/);
});
test('disabled config never reserves or calls Jira',async()=>{const fail=()=>{throw Error('unexpected');};await assert.rejects(submitCommercialCase({...cfg,enabled:false},src,{reserve:fail,finalize:fail},fail),/JIRA_NOT_CONFIGURED/);});
test('one reservation, concurrent duplicate withheld, later call returns same Jira issue',async()=>{
 const s=store();let calls=0;const send=async(url,opt)=>{calls++;assert.equal(url,'https://api.atlassian.com/ex/jira/'+cfg.cloudId+'/rest/servicedeskapi/request');assert.equal(opt.method,'POST');assert.equal(opt.redirect,'error');const body=JSON.parse(opt.body);assert.equal(body.serviceDeskId,'1');assert.equal(body.requestTypeId,'1');assert.match(body.requestFieldValues.summary,/cancellation NXCASE-V1-/);assert.ok(!opt.body.includes(src.id));return new Response(JSON.stringify({issueKey:'DEV-123',issueId:'456',serviceDeskId:'1',requestTypeId:'1'}),{status:201});};
 const results=await Promise.all([submitCommercialCase(cfg,src,s,send),submitCommercialCase(cfg,src,s,send)]);
 assert.equal(calls,1);assert.ok(results.some(r=>r.status==='LINKED'));assert.ok(results.some(r=>r.status==='REVIEW'));
 assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'LINKED',issueKey:'DEV-123',issueId:'456'});assert.equal(calls,1);
});
test('ambiguous transport, conflict, wrong project or desk never resubmit',async()=>{
 for(const mock of [async()=>{throw Error('secret');},async()=>new Response('',{status:409}),async()=>new Response(JSON.stringify({issueKey:'OTHER-1',issueId:'1'}),{status:201}),async()=>new Response(JSON.stringify({issueKey:'DEV-1',issueId:'1',serviceDeskId:'2'}),{status:201})]){
  const s=store();let calls=0;const send=async()=>{calls++;return mock();};assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});assert.equal(calls,1);
 }
});
test('finalization failure after remote creation is held for reconciliation',async()=>{
 const s=store();s.finalize=async()=>{throw Error('database');};let calls=0;
 const send=async()=>{calls++;return new Response(JSON.stringify({issueKey:'DEV-2',issueId:'9'}),{status:201});};
 assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});
 assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});assert.equal(calls,1);
});

test('201 requires positive, consistent desk and type metadata before persisting any link',async()=>{
 const valid={issueKey:'DEV-12',issueId:'123'};
 for(const metadata of [{serviceDeskId:'1',requestTypeId:1},{serviceDesk:{id:'1'},requestType:{id:1}},{serviceDeskId:1,requestTypeId:'1',serviceDesk:{id:'1'},requestType:{id:1}}]){
  const s=store();
  assert.deepEqual(await submitCommercialCase(cfg,src,s,async()=>new Response(JSON.stringify({...valid,...metadata}),{status:201})),{status:'LINKED',issueKey:'DEV-12',issueId:'123'});
 }
 for(const metadata of [{},{serviceDeskId:'1'},{requestTypeId:'1'},{serviceDeskId:'1',requestTypeId:'1',serviceDesk:{id:'2'}},{serviceDeskId:'1',requestTypeId:'1',requestType:{id:'2'}},{serviceDesk:{id:'2'},requestType:{id:'1'}},{serviceDesk:{id:'1'},requestType:{id:'2'}},{serviceDeskId:1,requestTypeId:1,requestType:null},{serviceDeskId:1,requestTypeId:1,serviceDesk:[]}]){
  const s=store();let calls=0;
  const send=async()=>{calls++;return new Response(JSON.stringify({...valid,...metadata}),{status:201});};
  assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});
  assert.deepEqual(await submitCommercialCase(cfg,src,s,send),{status:'REVIEW'});assert.equal(calls,1);
 }
});
