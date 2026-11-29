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
const {firestoreCommercialCaseStore}=load('commercial-case-firestore.ts',{'./commercial-case-intake':intake,'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:app=>app.db}});
const source={collection:'commercial_support_requests',id:'a'.repeat(64),kind:'cancellation'};
const original={createdAt:Timestamp.now(),status:'OPEN',kind:'cancellation',uid:'fixture-user'};
function fake(data,projectId='nixinx-bt'){
 let tail=Promise.resolve(),writes=0;
 const db={projectId,collection:()=>({doc:()=>({})}),runTransaction(fn){
  const run=tail.then(async()=>{
   const updates=[];const result=await fn({get:async()=>({exists:!!data,data:()=>data}),update:(_ref,fields)=>updates.push(fields)});
   for(const fields of updates){writes++;for(const [key,value] of Object.entries(fields)){if(key.startsWith('jiraCase.'))data.jiraCase[key.slice(9)]=value;else data[key]=value;}}
   return result;
  });tail=run.catch(()=>{});return run;
 }};return {app:{options:{projectId},db},get writes(){return writes;},get data(){return data;}};
}
test('wrong database, absent source, mismatched kind and missing consent fail closed',async()=>{
 assert.throws(()=>firestoreCommercialCaseStore(fake({},'other').app),/CASE_DATABASE_UNVERIFIED/);
 for(const value of [undefined,{...original,kind:'claim'},{...original,uid:''}]){
  const f=fake(value);await assert.rejects(firestoreCommercialCaseStore(f.app).reserve(source,intake.describeCommercialCase(source)),/CASE_SOURCE_UNVERIFIED/);assert.equal(f.writes,0);
 }
 const lead={collection:'marketing_leads',id:'b'.repeat(20),kind:'lead'};
 const f=fake({createdAt:Timestamp.now(),source:'nixinx.com',status:'new',schemaVersion:1});
 await assert.rejects(firestoreCommercialCaseStore(f.app).reserve(lead,intake.describeCommercialCase(lead)),/CASE_SOURCE_UNVERIFIED/);
 const consultation={collection:'marketing_assessment_notifications',id:'consultation-requested:NX-12345678',kind:'consultation'};
 await assert.rejects(firestoreCommercialCaseStore(f.app).reserve(consultation,intake.describeCommercialCase(consultation)),/CONSULTATION_CONSENT_GATE_PENDING/);
 assert.equal(f.writes,0);
});
test('serialized reservation, matching finalization and persisted link',async()=>{
 const f=fake({...original});const a=firestoreCommercialCaseStore(f.app),b=firestoreCommercialCaseStore(f.app),record=intake.describeCommercialCase(source);
 const [r,s]=await Promise.all([a.reserve(source,record),b.reserve(source,record)]);
 assert.equal(r.status,'RESERVED');assert.equal(s.status,'REVIEW');assert.equal(f.writes,1);
 await assert.rejects(a.finalize(source,record.reference,'b'.repeat(36),{status:'REVIEW'}),/CASE_BINDING_CONFLICT/);
 await a.finalize(source,record.reference,r.attempt,{status:'LINKED',issueKey:'DEV-12',issueId:'123'});
 assert.deepEqual(await b.reserve(source,record),{status:'LINKED',issueKey:'DEV-12',issueId:'123'});assert.equal(f.writes,2);
 await assert.rejects(a.finalize(source,record.reference,r.attempt,{status:'REVIEW'}),/CASE_BINDING_CONFLICT/);
 assert.equal(f.data.status,'OPEN');assert.equal(f.data.uid,'fixture-user');
});
test('ambiguous outcomes and category conflicts never retry or overwrite',async()=>{
 const f=fake({...original});const s=firestoreCommercialCaseStore(f.app),record=intake.describeCommercialCase(source);
 const r=await s.reserve(source,record);await s.finalize(source,record.reference,r.attempt,{status:'REVIEW'});
 assert.deepEqual(await s.reserve(source,record),{status:'REVIEW'});
 const other={...source,kind:'claim'};
 await assert.rejects(s.reserve(other,intake.describeCommercialCase(other)),/CASE_BINDING_CONFLICT/);
 assert.equal(f.writes,2);
});
