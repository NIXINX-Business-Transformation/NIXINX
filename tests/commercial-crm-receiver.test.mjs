import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {createCrmQueueHttpHandler} from '../lib/commercial-crm-queue-http-handler.mjs';
import {buildQueueRequest,buildCaseRequest,WORKLOAD_SUBJECT,QUEUE_ENDPOINT} from '../lib/crm-protocol/commercial-queue-protocol.mjs';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-crm-receiver.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'12345'};
const ref='NXCASE-V1-'+'a'.repeat(64),row={key:'DEV-42',summary:'NIXINX lead '+ref,state:'OPEN',statusId:'1',updated:'2026-11-29T12:00:00Z'};
const data={qaFixture:'fixture0000000000000',jiraCase:{issueKey:'DEV-42',reference:ref}},source={kind:'lead',collection:'marketing_leads',id:'fixture0000000000000'};
const env={VERCEL:'1',VERCEL_ENV:'production',CRM_RECEIVER_AUTH_ENABLED:'true',JIRA_INTEGRATION_ENABLED:'true'};
function fixture(){
 const calls=[],seen=new Set(),state={allow:true,valid:true};
 const app={options:{projectId:'nixinx-bt'}},deps={'server-only':{},
 './commercial-case-intake':{describeCommercialCase:()=>({reference:ref})},
 './commercial-crm-authorization':{createCommercialCrmAuthorization(o){calls.push('auth');return {beginRequest(){calls.push('request');let current;
  const sourceCheck=async(i,s,d)=>i===current&&o.authorizeOriginalSource({identity:i,operation:'queue.read',key:row.key,source:s,data:d});
  return {verifyWorkloadProof:async({audience})=>{const now=Math.floor(Date.now()/1000);return {iss:'https://accounts.google.com',sub:WORKLOAD_SUBJECT,aud:audience,iat:now,exp:now+3600};},
  verifyOperatorProof:async()=>{current=state.valid?{...identity}:null;return current;},
  loadCommercialOperators:async()=>[{...identity,active:true,role:'commercial-operator',readOperations:['queue.read','case.read','case.transitions.read'],readSourceCategories:['lead']}],
  authorizeCaseOperation:async({identity:i})=>i===current,authorizeQueueSource:sourceCheck,authorizeCaseRead:sourceCheck,authorizeTransitionRead:sourceCheck};
 }}}},
 './commercial-crm-transport-store':{createCrmTransportStore(o){assert.equal(o.app,app);assert.equal(o.approved,true);calls.push('store');return {reserveOnce:async({requestId})=>{calls.push('reserve');if(seen.has(requestId))return false;seen.add(requestId);return true;},ownsCursor:async()=>false,resolveCursor:async()=>null,issueCursor:async()=>{throw Error('unexpected cursor');}};}},
 './commercial-crm-binding-resolver':{createCommercialOriginalSourcePolicy(o){assert.equal(o.app,app);assert.equal(o.sourceEvidenceVerified,true);return async()=>state.allow;},createCommercialBindingResolver(o){return async({identity:i})=>o.authorizeSource(i,source,data);},createCommercialCaseReader(o){return async({identity:i,operation})=>{if(!await o.authorizeCaseRead(i,source,data)||operation==='case.transitions.read'&&!await o.authorizeTransitionRead(i,source,data))return {status:'DENIED'};calls.push('detail');return {status:'OK',record:{key:row.key,category:'lead',state:'OPEN',updated:row.updated},...(operation==='case.transitions.read'?{transitions:[]}:{})};};}},
 './commercial-jira-oauth':{getCommercialJiraConfig:async()=>{calls.push('jiraConfig');return {fixture:true};}},
 './commercial-request-queue':{readCommercialQueue:async(_c,_t,_s,key)=>{if(key)calls.push('scope:'+key);calls.push('queue');return {items:[row]};}},
 './crm-protocol/pilot-write-policy.mjs':{canExecuteApprovedPilotWrite:()=>false,PILOT_WRITE_EXPIRES:1796169600000},
 './commercial-crm-queue-http-handler.mjs':{createCrmQueueHttpHandler}};
 const m={exports:{}};new Function('module','exports','require','process',src)(m,m.exports,k=>deps[k]??require(k),{env});
 const opts={app,enabled:true,privacyVerified:true,transportVerified:true,sourceEvidenceVerified:true};
 return {create:m.exports.createCommercialCrmReceiver,opts,calls,state};
}
const request=q=>new Request(QUEUE_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer fixture.workload'},body:JSON.stringify(q.envelope)});
test('requires all real runtime gates before constructing any dependency',()=>{
 for(const change of [{enabled:false},{privacyVerified:false},{transportVerified:false},{app:{options:{projectId:'nixinx-crm'}}},{sourceEvidenceVerified:false}]){
  const f=fixture();assert.throws(()=>f.create({...f.opts,...change}),/CRM_RECEIVER_UNAVAILABLE/);assert.deepEqual(f.calls,[]);
 }
 const f=fixture();env.JIRA_INTEGRATION_ENABLED='false';try{assert.throws(()=>f.create(f.opts),/CRM_RECEIVER_UNAVAILABLE/);assert.deepEqual(f.calls,[]);}finally{env.JIRA_INTEGRATION_ENABLED='true';}
});
test('single durable store shared across fresh request authorizations, real protocol denies replay',async()=>{
 const f=fixture(),handler=f.create(f.opts),q=buildQueueRequest({operatorProof:'fixture.operator'});
 assert.deepEqual(f.calls,['auth','store']);
 const res=await handler(request(q));assert.equal(res.status,200);assert.equal((await res.json()).page.items.length,1);
 assert.equal((await handler(request(q))).status,403);
 assert.equal(f.calls.filter(x=>x==='store').length,1);assert.equal(f.calls.filter(x=>x==='request').length,2);assert.equal(f.calls.filter(x=>x==='queue').length,1);
});
test('source denial excludes queue rows and denies detail; bad operator never reserves or calls Jira',async()=>{
 const f=fixture(),handler=f.create(f.opts);f.state.allow=false;
 const res=await handler(request(buildQueueRequest({operatorProof:'fixture.operator'})));assert.equal(res.status,200);assert.deepEqual((await res.json()).page.items,[]);
 assert.equal((await handler(request(buildCaseRequest({operatorProof:'fixture.operator',operation:'case.read',key:row.key})))).status,403);
 const before=f.calls.filter(x=>x==='reserve'||x==='jiraConfig').length;f.state.valid=false;
 assert.equal((await handler(request(buildQueueRequest({operatorProof:'fixture.operator'})))).status,403);
 assert.equal(f.calls.filter(x=>x==='reserve'||x==='jiraConfig').length,before);
});

test('pilot only admits exact synthetic source and excludes other issue before reader',async()=>{
 const f=fixture(),handler=f.create({...f.opts,privacyVerified:false,sourceEvidenceVerified:false,pilot:{key:row.key,sourceId:source.id}});
 const q=await handler(request(buildQueueRequest({operatorProof:'fixture.operator'})));assert.equal(q.status,200);assert.equal((await q.json()).page.items.length,1);assert.ok(f.calls.includes('scope:DEV-42'));
 const other=await handler(request(buildCaseRequest({operatorProof:'fixture.operator',operation:'case.read',key:'DEV-99'})));assert.equal(other.status,403);assert.ok(!f.calls.includes('detail'));
 data.qaFixture='other';try{const denied=await handler(request(buildQueueRequest({operatorProof:'fixture.operator'})));assert.deepEqual((await denied.json()).page.items,[]);}finally{data.qaFixture=source.id;}
});
