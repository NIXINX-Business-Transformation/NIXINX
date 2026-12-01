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
 let reads=0,proofs=0,auths=0,details=0,transitions=0;
 const snap=r=>({id:r.id,exists:true,data:()=>r.data,ref:{get:async()=>({exists:!!r.data,data:()=>r.data})}});
 const db={collection:collection=>({where:(field,op,value)=>({limit:n=>({get:async()=>{reads++;assert.equal(op,'==');assert.equal(n,2);return {docs:records.filter(r=>r.collection===collection&&r.data?.jiraCase?.[field.split('.')[1]]===value).slice(0,n).map(snap)}}})})})};
 const {createCommercialBindingResolver,createCommercialCaseBindingResolver,createCommercialCaseReader}=load('commercial-crm-binding-resolver.ts',{'./commercial-case-intake':intake,'./commercial-request-queue':{readCommercialCaseDetail:async(config,b)=>{details++;assert.equal(b.issueId,'123');return {key,category:'support',state:opts.changed&&details>1?'DONE':'OPEN',updated:'2026-11-29T12:00:00.000Z'}},readCommercialTransitionsById:async(config,id)=>{transitions++;assert.equal(id,'123');return [{id:'21',name:'private',targetState:'DONE',hasScreen:true,requiredFields:['resolution'],resolutionOptions:[{id:'1',name:'private'}]}]}},'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:()=>db},'./commercial-case-reconciliation':{findCommercialCaseEvidence:async(config,s)=>{proofs++;assert.deepEqual(s,source);return opts.evidence??{status:'CANDIDATE',issueKey:key,issueId:'123',reference}}}});
 const resolve=createCommercialBindingResolver({app:{options:{projectId:'nixinx-bt'}},authorizeSource:async(i,s,d)=>{auths++;assert.deepEqual(i,identity);return opts.authorized??true},getJiraConfig:async()=>({fixture:true})});
 const resolveCase=createCommercialCaseBindingResolver({app:{options:{projectId:'nixinx-bt'}},authorizeCaseRead:async(i,s,d)=>{auths++;assert.deepEqual(i,identity);return opts.caseAuthorized===true},getJiraConfig:async()=>({fixture:true})});
 const readCase=createCommercialCaseReader({app:{options:{projectId:'nixinx-bt'}},enabled:opts.enabled??true,privacyVerified:opts.privacy??true,authorizeCaseRead:async()=>opts.caseAuthorized===true,authorizeTransitionRead:async()=>opts.transitionAuthorized===true,getJiraConfig:async()=>({fixture:true})});
 return {resolve,resolveCase,readCase,reads:()=>reads,proofs:()=>proofs,auths:()=>auths,details:()=>details,transitions:()=>transitions};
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

test('case composition reads independently authorized detail; does not authorize transition metadata',async()=>{
 const f=fixture(undefined,{caseAuthorized:true});
 assert.equal((await f.readCase({identity,key,operation:'case.read'})).status,'OK');
 assert.equal((await f.readCase({identity,key,operation:'case.transitions.read'})).status,'DENIED');
 assert.equal(f.details(),1);assert.equal(f.transitions(),0);
});
test('transition metadata independently authorized, minimal, and unavailable if detail changes',async()=>{
 const f=fixture(undefined,{caseAuthorized:true,transitionAuthorized:true});
 const r=await f.readCase({identity,key,operation:'case.transitions.read'});
 assert.equal(r.status,'OK');assert.deepEqual(r.transitions,[{id:'21',targetState:'DONE',requiresInput:true}]);
 assert.equal(f.details(),2);assert.equal(f.transitions(),1);assert.ok(!JSON.stringify(r).includes('private'));
 const changed=fixture(undefined,{caseAuthorized:true,transitionAuthorized:true,changed:true});
 assert.equal((await changed.readCase({identity,key,operation:'case.transitions.read'})).status,'UNAVAILABLE');
});
test('disabled, privacy pending, or write operation never reads source or Jira',async()=>{
 for(const opts of [{enabled:false},{privacy:false},{}]){
  const f=fixture(undefined,{...opts,caseAuthorized:true,transitionAuthorized:true});
  const operation=opts.enabled===false||opts.privacy===false?'case.read':'case.transition.execute';
  assert.notEqual((await f.readCase({identity,key,operation})).status,'OK');
  assert.equal(f.reads(),0);assert.equal(f.proofs(),0);assert.equal(f.details(),0);assert.equal(f.transitions(),0);
 }
});


test('transition-only source permission cannot disclose detail or query Jira',async()=>{
 const f=fixture(undefined,{transitionAuthorized:true});
 assert.equal((await f.readCase({identity,key,operation:'case.transitions.read'})).status,'DENIED');
 assert.equal(f.proofs(),0);assert.equal(f.details(),0);assert.equal(f.transitions(),0);
});

test('original-source policy checks current authenticated request holder and excludes unaccredited sources',async()=>{
 const base={...original,email:'fixture@example.invalid',appId:null};
 const app={options:{projectId:'nixinx-bt'}};
 let lookups=0,holder={uid:base.uid,email:base.email,disabled:false,emailVerified:true};
 const deps={'./commercial-case-intake':intake,'./commercial-request-queue':{},'./commercial-case-reconciliation':{},'firebase-admin/auth':{getAuth(a){assert.equal(a,app);return {getUser:async uid=>{lookups++;assert.equal(uid,base.uid);if(!holder)throw Error('fixture unavailable');return holder;}}}}};
 const {createCommercialOriginalSourcePolicy}=load('commercial-crm-binding-resolver.ts',deps);
 assert.throws(()=>createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified:false}),/CRM_SOURCE_POLICY_UNVERIFIED/);
 const authorize=createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified:true});
 const request={identity,operation:'case.read',key,source,data:base};
 assert.equal(await authorize(request),true);
 for(const kind of ['claim','cancellation']){
  const s={...source,kind};
  assert.equal(await authorize({...request,source:s,data:{...base,kind,appId:kind==='cancellation'?'fixture-app':null}}),true);
 }
 const before=lookups;
 for(const change of [{source:{collection:'marketing_leads',id:'x'.repeat(20),kind:'lead'}},{source:{collection:'marketing_assessment_notifications',id:'consultation-requested:NX-12345678',kind:'consultation'}},{operation:'case.transition.execute'},{data:{...base,status:'CLOSED'}},{data:{...base,uid:''}},{data:{...base,jiraCase:{issueKey:'DEV-43'}}},{source:{...source,id:'invalid'}}]){
  assert.equal(await authorize({...request,...change}),false);
 }
 assert.equal(lookups,before);
 for(const changed of [{...holder,disabled:true},{...holder,emailVerified:false},{...holder,email:'other@example.invalid'},{...holder,uid:'other'},null]){
  holder=changed;assert.equal(await authorize(request),false);
 }
});

test('lead original permits only explicit active follow-up consent, never historical or withdrawn',async()=>{
 const lead={collection:'marketing_leads',id:'x'.repeat(20),kind:'lead'};
 const current={source:'nixinx.com',schemaVersion:1,status:'new',createdAt:Timestamp.fromMillis(1000),consentAt:Timestamp.fromMillis(1000),privacyNoticeVersion:'2026-11-30',crmFollowUpConsent:'ACTIVE',jiraCase:{issueKey:key}};
 const {createCommercialOriginalSourcePolicy}=load('commercial-crm-binding-resolver.ts',{'./commercial-case-intake':intake,'./commercial-request-queue':{},'./commercial-case-reconciliation':{},'firebase-admin/auth':{getAuth:()=>({getUser:async()=>{throw Error('unexpected Auth read for lead')}})}});
 const authorize=createCommercialOriginalSourcePolicy({app:{options:{projectId:'nixinx-bt'}},sourceEvidenceVerified:true});
 const input={identity,operation:'case.read',key,source:lead,data:current};
 assert.equal(await authorize(input),true);
 for(const patch of [{crmFollowUpConsent:undefined},{crmFollowUpConsent:'WITHDRAWN'},{crmFollowUpConsent:true},{privacyNoticeVersion:'unknown'},{privacyNoticeVersion:'2026-11-18'},{consentAt:undefined},{consentAt:Timestamp.fromMillis(Date.now()+600000)},{status:'closed'},{source:'other'},{jiraCase:{issueKey:'DEV-99'}}]){
  assert.equal(await authorize({...input,data:{...current,...patch}}),false);
 }
 assert.equal(await authorize({...input,source:{...lead,id:'invalid'}}),false);
});
test('lead state is persisted by the existing consent-gated server creation, not a backfill',()=>{
 const route=fs.readFileSync(new URL('../app/api/leads/route.ts',import.meta.url),'utf8');
 assert.match(route,/if\(!consent\|\|/);
 assert.match(route,/tx\.create\(leadRef,\{[\s\S]*?consentAt:FieldValue\.serverTimestamp\(\)[\s\S]*?crmFollowUpConsent:'ACTIVE'/);
});

 test('notice exposes approved withdrawal contact in all three locales and version matches new source gate',()=>{
 const notice=fs.readFileSync(new URL('../lib/i18n.ts',import.meta.url),'utf8');
 assert.match(notice,/withdraw consent to commercial follow-up, by contacting admin@nixinx\.com/);
 assert.match(notice,/retirar tu consentimiento para el seguimiento comercial, escribiendo a admin@nixinx\.com/);
 assert.match(notice,/retirer votre consentement au suivi commercial, en écrivant à admin@nixinx\.com/);
 const route=fs.readFileSync(new URL('../app/api/leads/route.ts',import.meta.url),'utf8');
 assert.match(route,/privacyNoticeVersion:'2026-11-30',crmFollowUpConsent:'ACTIVE'/);
});


test('withdrawal in the same original immediately excludes fresh queue, detail and transition reads',async()=>{
 const lead={collection:'marketing_leads',id:'x'.repeat(20),kind:'lead'};
 const ref=intake.describeCommercialCase(lead).reference;
 let record={source:'nixinx.com',schemaVersion:1,status:'new',createdAt:Timestamp.fromMillis(1000),consentAt:Timestamp.fromMillis(1000),privacyNoticeVersion:'2026-11-30',crmFollowUpConsent:'ACTIVE',jiraCase:{schemaVersion:1,status:'LINKED',category:'lead',reference:ref,issueKey:key,issueId:'123',attempt:'12345678-1234-4123-8123-123456789abc'}};
 let proofs=0,details=0,transitions=0,configs=0,auths=0;
 const snapshot=()=>({id:lead.id,exists:true,data:()=>record});
 const db={collection:collection=>({where:(field,op,value)=>({limit:n=>({get:async()=>{
  assert.equal(op,'==');assert.equal(n,2);
  return {docs:collection===lead.collection&&record.jiraCase[field.split('.')[1]]===value?[{...snapshot(),ref:{get:async()=>snapshot()}}]:[]};
 }})})})};
 const {createCommercialOriginalSourcePolicy,createCommercialBindingResolver,createCommercialCaseReader}=load('commercial-crm-binding-resolver.ts',{
  './commercial-case-intake':intake,
  'firebase-admin/auth':{getAuth:()=>({getUser:async()=>{auths++;throw Error('unexpected Auth read for lead')}})},
  'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:()=>db},
  './commercial-case-reconciliation':{findCommercialCaseEvidence:async(c,s)=>{proofs++;assert.deepEqual(s,lead);return {status:'CANDIDATE',issueKey:key,issueId:'123',reference:ref}}},
  './commercial-request-queue':{readCommercialCaseDetail:async()=>{details++;return {key,category:'lead',state:'OPEN',updated:'2026-11-30T12:00:00.000Z'}},readCommercialTransitionsById:async()=>{transitions++;return []}}
 });
 const app={options:{projectId:'nixinx-bt'}};
 const policy=createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified:true});
 const getJiraConfig=async()=>{configs++;return {fixture:true}};
 const check=operation=>async(i,s,d)=>policy({identity:i,source:s,data:d,operation,key});
 const queue=createCommercialBindingResolver({app,getJiraConfig,authorizeSource:check('queue.read')});
 const reader=createCommercialCaseReader({app,getJiraConfig,enabled:true,privacyVerified:true,authorizeCaseRead:check('case.read'),authorizeTransitionRead:check('case.transitions.read')});
 const q={identity,key,reference:ref,category:'lead'};
 assert.equal(await queue(q),true);
 for(const operation of ['case.read','case.transitions.read'])assert.equal((await reader({identity,key,operation})).status,'OK');
 const before={proofs,details,transitions,configs,auths};
 assert.ok(before.proofs>0&&before.details>0&&before.transitions>0);
 const preserved={...record};
 // Simulate the approved manual update to the original, not a real Firestore write.
 record={...record,crmFollowUpConsent:'WITHDRAWN'};
 assert.deepEqual({...record,crmFollowUpConsent:'ACTIVE'},preserved);
 assert.equal(await queue(q),false);
 for(const operation of ['case.read','case.transitions.read'])assert.equal((await reader({identity,key,operation})).status,'DENIED');
 assert.deepEqual({proofs,details,transitions,configs,auths},before);
});

test('scoped same-request reconciliation reuse preserves separate fresh source and permission checks',async()=>{
 const lead={collection:'marketing_leads',id:'x'.repeat(20),kind:'lead'},key='DEV-2',reference=intake.describeCommercialCase(lead).reference;
 const app={options:{projectId:'nixinx-bt'}},scope={key,sourceId:lead.id,reference};
 const initial={createdAt:Timestamp.now(),source:'nixinx.com',schemaVersion:1,consentAt:Timestamp.now(),crmFollowUpConsent:'ACTIVE',jiraCase:{schemaVersion:1,status:'LINKED',category:'lead',reference,issueKey:key,issueId:'123',attempt:'12345678-1234-4123-8123-123456789abc'}};
 for(const scenario of ['same-request','withdrawn','duplicate','changed-attempt','changed-identity','new-request','case-denied','transition-denied','before-record','before-record-changed','before-record-detail']){
  let sourceData=initial,duplicate=false,proofs=0,reads=0,detailCalls=0,caseAuth=0,transitionAuth=0,active=0,peak=0;
  const beforeRecord={key,category:'lead',state:'DONE',updated:'2026-12-01T05:36:26.073Z'};
  const record=()=>({id:lead.id,exists:true,data:()=>sourceData,ref:{get:async()=>({exists:true,data:()=>sourceData})}});
  const db={collection:collection=>({where:(field,op,value)=>({limit:n=>({get:async()=>{reads++;active++;peak=Math.max(peak,active);await Promise.resolve();active--;const matches=sourceData.jiraCase[field.split('.')[1]]===value;return {docs:matches&&collection===lead.collection?(duplicate?[record(),{...record(),id:'y'.repeat(20)}]:[record()]):[]};}})})})};
  const {createCommercialBindingResolver,createCommercialCaseReader}=load('commercial-crm-binding-resolver.ts',{'./commercial-case-intake':intake,'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:()=>db},'./commercial-case-reconciliation':{findCommercialCaseEvidence:async()=>{proofs++;return {status:'CANDIDATE',issueKey:key,issueId:'123',reference,...(scenario.startsWith('before-record')?{record:beforeRecord}:{})};}},'./commercial-request-queue':{readCommercialCaseDetail:async()=>{detailCalls++;return scenario==='before-record-changed'?{...beforeRecord,updated:'2026-12-01T05:36:27.073Z'}:{...beforeRecord};},readCommercialTransitionsById:async()=>[]}});
  const holder={scope},options={app,parallelPilotRead:true,pilotReadEvidence:holder,getJiraConfig:async()=>({fixture:true})};
  const queue=createCommercialBindingResolver({...options,authorizeSource:async()=>true});
  assert.equal(await queue({identity,key,reference,category:'lead'}),true);
  assert.equal(proofs,1);assert.equal(reads,6);peak=0;
  if(scenario==='withdrawn')sourceData={...initial,crmFollowUpConsent:'WITHDRAWN'};
  if(scenario==='duplicate')duplicate=true;
  if(scenario==='changed-attempt')sourceData={...initial,jiraCase:{...initial.jiraCase,attempt:'22345678-1234-4123-8123-123456789abc'}};
  const reader=createCommercialCaseReader({...options,pilotReadEvidence:scenario==='new-request'?{scope}:holder,enabled:true,privacyVerified:true,authorizeCaseRead:async(i,s,d)=>{caseAuth++;return scenario!=='case-denied'&&d.crmFollowUpConsent==='ACTIVE';},authorizeTransitionRead:async()=>{transitionAuth++;return scenario!=='transition-denied';}});
  const result=await reader({identity:scenario==='changed-identity'?{...identity}:identity,key,operation:scenario==='before-record-detail'?'case.read':'case.transitions.read'});
  const ok=['same-request','new-request','before-record','before-record-detail'].includes(scenario);assert.equal(result.status,ok?'OK':scenario==='before-record-changed'?'UNAVAILABLE':'DENIED');assert.equal(proofs,scenario==='new-request'?2:1);assert.equal(detailCalls,scenario.startsWith('before-record')?1:ok?2:0);
  if(scenario!=='duplicate'){assert.equal(reads,12);assert.equal(caseAuth,1);}
  if(ok)assert.equal(transitionAuth,scenario==='before-record-detail'?0:1);
  if(scenario==='same-request')assert.equal(peak,6);
  if(scenario==='new-request')assert.equal(peak,3);
 }
});
