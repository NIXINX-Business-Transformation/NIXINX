import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {Timestamp} from 'firebase-admin/firestore';
const require=createRequire(import.meta.url);
function load(file,deps={}){
 const src=ts.transpileModule(fs.readFileSync(new URL('../lib/'+file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};new Function('module','exports','require',src)(m,m.exports,k=>deps[k]??require(k));return m.exports;
}
const intake=load('commercial-case-intake.ts');
const source={collection:'commercial_support_requests',id:'a'.repeat(64),kind:'support'};
const reference=intake.describeCommercialCase(source).reference,key='DEV-42';
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'1234'};
const input={identity,key,reference,category:'support'};
const original={createdAt:Timestamp.now(),uid:'customer-fixture',kind:'support',status:'OPEN',jiraCase:{schemaVersion:1,status:'LINKED',category:'support',reference,issueKey:key,issueId:'123',attempt:'12345678-1234-4123-8123-123456789abc'}};
function fixture(records=[{collection:source.collection,id:source.id,data:original}],opts={}){
 let reads=0,proofs=0,auths=0;
 const snap=r=>({id:r.id,exists:true,data:()=>r.data,ref:{get:async()=>({exists:!!r.data,data:()=>r.data})}});
 const db={collection:collection=>({where:(field,op,value)=>({limit:n=>({get:async()=>{reads++;assert.equal(op,'==');assert.equal(n,2);return {docs:records.filter(r=>r.collection===collection&&r.data?.jiraCase?.[field.split('.')[1]]===value).slice(0,n).map(snap)}}})})})};
 const {createCommercialBindingResolver,createCommercialCaseBindingResolver}=load('commercial-crm-binding-resolver.ts',{'./commercial-case-intake':intake,'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:()=>db},'./commercial-case-reconciliation':{findCommercialCaseEvidence:async(config,s)=>{proofs++;assert.deepEqual(s,source);return opts.evidence??{status:'CANDIDATE',issueKey:key,issueId:'123',reference}}}});
 const resolve=createCommercialBindingResolver({app:{options:{projectId:'nixinx-bt'}},authorizeSource:async(i,s,d)=>{auths++;assert.deepEqual(i,identity);return opts.authorized??true},getJiraConfig:async()=>({fixture:true})});
 const resolveCase=createCommercialCaseBindingResolver({app:{options:{projectId:'nixinx-bt'}},authorizeCaseRead:async(i,s,d)=>{auths++;assert.deepEqual(i,identity);return opts.caseAuthorized===true},getJiraConfig:async()=>({fixture:true})});
 return {resolve,resolveCase,reads:()=>reads,proofs:()=>proofs,auths:()=>auths};
}
test('existing original only, exact source/ref/key/id and bounded reads, no data returned',async()=>{
 const f=fixture();assert.equal(await f.resolve(input),true);assert.equal(f.reads(),6);assert.equal(f.proofs(),1);assert.equal(f.auths(),1);
});
test('unapproved or mismatched proof never establishes binding',async()=>{
 for(const opts of [{authorized:false},{evidence:{status:'REVIEW'}},{evidence:{status:'CANDIDATE',issueKey:key,issueId:'999',reference}}]){
  const f=fixture(undefined,opts);assert.equal(await f.resolve(input),false);if(opts.authorized===false)assert.equal(f.proofs(),0);
 }
});
test('duplicate key or ref across collections, missing link, wrong original id and consent pending denied',async()=>{
 const r={collection:source.collection,id:source.id,data:original};
 for(const records of [[],[r,{...r,collection:'marketing_leads'}],[r,{...r,id:'b'.repeat(64),data:{...original,jiraCase:{...original.jiraCase,reference:'NXCASE-V1-'+'b'.repeat(64)}}}],[{...r,id:'b'.repeat(64)}],[{...r,data:{...original,jiraCase:{...original.jiraCase,status:'PENDING'}}}]]){
  const f=fixture(records);assert.equal(await f.resolve(input),false);assert.equal(f.proofs(),0);
 }
 const f=fixture();assert.equal(await f.resolve({...input,category:'consultation'}),false);assert.equal(f.reads(),0);
 assert.equal(await f.resolve({...input,identity:{...identity,projectId:'other'}}),false);assert.equal(f.reads(),0);
});

test('case detail resolves key only, not browser-supplied reference or category',async()=>{
 const f=fixture(undefined,{caseAuthorized:true});
 assert.deepEqual(await f.resolveCase({identity,key,reference:'forged',category:'lead'}),{key,issueId:'123',reference,category:'support'});
 assert.equal(f.reads(),6);assert.equal(f.proofs(),1);assert.equal(f.auths(),1);
});
test('queue access alone does not authorize detail; no Jira proof without explicit case policy',async()=>{
 const f=fixture();
 assert.equal(await f.resolveCase({identity,key}),null);assert.equal(f.proofs(),0);
 assert.equal(await f.resolve(input),true);
});
test('case key ambiguous, consultation, bad key and mismatched immutable ID denied',async()=>{
 const r={collection:source.collection,id:source.id,data:original};
 for(const records of [[],[r,{...r,collection:'marketing_leads'}],[{...r,collection:'marketing_assessment_notifications'}],[{...r,data:{...original,jiraCase:{...original.jiraCase,reference:'NXCASE-V1-'+'b'.repeat(64)}}}]]){
  const f=fixture(records,{caseAuthorized:true});assert.equal(await f.resolveCase({identity,key}),null);assert.equal(f.proofs(),0);
 }
 const f=fixture(undefined,{caseAuthorized:true,evidence:{status:'CANDIDATE',issueKey:key,issueId:'999',reference}});
 assert.equal(await f.resolveCase({identity,key:'OTHER-42'}),null);assert.equal(f.reads(),0);
 assert.equal(await f.resolveCase({identity,key}),null);
});
