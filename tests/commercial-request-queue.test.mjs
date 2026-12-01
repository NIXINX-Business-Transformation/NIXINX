import test from 'node:test';
import {createCommercialStageMapping} from '../lib/commercial-stage-mapping.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-request-queue.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const m={exports:{}};new Function('module','exports',source)(m,m.exports);
const {readCommercialQueue,queueState,readCommercialTransitions,readCommercialTransitionsById,readCommercialCaseDetail}=m.exports;
const cfg={enabled:true,projectKey:'DEV',cloudId:'550cce4c-1445-4d1a-bcdf-91128478241a',authorization:'Bearer fixture'};
const issue={key:'DEV-1',fields:{project:{key:'DEV'},summary:'QA synthetic',status:{id:'1',name:'Abierta'},updated:'2026-11-28T20:00:00.000Z',description:'private',reporter:{emailAddress:'private@example.test'}}};
const json=v=>new Response(JSON.stringify(v),{status:200});
test('disabled or invalid project/credentials/cursor does not call Jira',async()=>{const send=()=>{throw Error('must not call')};for(const c of [{...cfg,enabled:false},{...cfg,projectKey:'DEV OR project = OTHER'},{...cfg,authorization:''},{...cfg,cloudId:'wrong-site'},{...cfg,authorization:'Basic fixture'}])await assert.rejects(readCommercialQueue(c,undefined,send),/JIRA_NOT_CONFIGURED/);await assert.rejects(readCommercialQueue(cfg,'bad\nheader',send),/JIRA_INVALID_CURSOR/);});
test('bounded project query projects minimal fields and preserves pagination',async()=>{const v=await readCommercialQueue(cfg,'cursor',async(url,opt)=>{assert.equal(url,'https://api.atlassian.com/ex/jira/550cce4c-1445-4d1a-bcdf-91128478241a/rest/api/3/search/jql');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');const body=JSON.parse(opt.body);assert.equal(body.jql,'project = DEV ORDER BY updated DESC, key DESC');assert.equal(body.maxResults,25);assert.equal(body.nextPageToken,'cursor');assert.deepEqual(body.fields,['summary','status','updated','project']);return json({issues:[issue],isLast:false,nextPageToken:'next'});});assert.deepEqual(v,{items:[{key:'DEV-1',summary:'QA synthetic',state:'OPEN',originalStatus:'Abierta',statusId:'1',updated:issue.fields.updated}],nextPageToken:'next'});assert.ok(!JSON.stringify(v).includes('private'));});
test('DEV workflow uses verified IDs, not translated labels or other project IDs',()=>{assert.deepEqual(['1','3','10002','10001','10000','99999','constructor'].map(id=>queueState('DEV',id)),['OPEN','IN_PROGRESS','WAITING','ESCALATED','DONE','UNKNOWN','UNKNOWN']);assert.equal(queueState('OTHER','10000'),'UNKNOWN');});
test('unknown ID with Done label is never silently closed',async()=>{const row={...issue,fields:{...issue.fields,status:{id:'99999',name:'Done'}}};const v=await readCommercialQueue(cfg,undefined,async()=>json({issues:[row],isLast:true}));assert.equal(v.items[0].state,'UNKNOWN');});
test('cross-project and malformed results fail closed',async()=>{for(const raw of [{issues:[{...issue,key:'OTHER-1'}],isLast:true},{issues:[{...issue,fields:{...issue.fields,project:{key:'OTHER'}}}],isLast:true},{issues:[],isLast:false},{issues:[],isLast:false,nextPageToken:'same'}])await assert.rejects(readCommercialQueue(cfg,'same',async()=>json(raw)),/JIRA_INVALID_RESPONSE/);});
test('empty queue is valid; access, throttling and transport failure are distinct',async()=>{assert.deepEqual(await readCommercialQueue(cfg,undefined,async()=>json({issues:[],isLast:true})),{items:[]});for(const [status,error] of [[401,'JIRA_ACCESS_DENIED'],[403,'JIRA_ACCESS_DENIED'],[429,'JIRA_RATE_LIMITED'],[500,'JIRA_UNAVAILABLE']])await assert.rejects(readCommercialQueue(cfg,undefined,async()=>new Response('private',{status})),new RegExp(error));await assert.rejects(readCommercialQueue(cfg,undefined,async()=>{throw Error('secret');}),/JIRA_UNAVAILABLE/);});

const complete={id:'21',name:'Completado',to:{id:'10000'},hasScreen:true,isAvailable:true,fields:{resolution:{required:true,allowedValues:[{id:'10000',name:'Listo'},{id:'10001',name:"Won't Do"},{id:'10002',name:'Known Error'}]}}};
test('read-only transition metadata preserves real targets and required resolution',async()=>{const rows=await readCommercialTransitions(cfg,'DEV-1',async(url,opt)=>{assert.equal(url,'https://api.atlassian.com/ex/jira/550cce4c-1445-4d1a-bcdf-91128478241a/rest/api/3/issue/DEV-1/transitions?expand=transitions.fields');assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');return json({transitions:[complete,{id:'31',name:'Escalar',to:{id:'10001'},hasScreen:false,fields:{},isAvailable:false},{id:'51',name:'Devolver al cliente',to:{id:'10002'},hasScreen:false,fields:{}}]});});assert.deepEqual(rows.map(x=>[x.id,x.targetState,x.requiredFields]),[['21','DONE',['resolution']],['51','WAITING',[]]]);assert.deepEqual(rows[0].resolutionOptions[0],{id:'10000',name:'Listo'});});
test('invalid issue keys, missing screen metadata and malformed options are rejected without write',async()=>{for(const key of ['OTHER-1','DEV-1/../../x','DEV-0'])await assert.rejects(readCommercialTransitions(cfg,key,()=>{throw Error('must not call')}),/JIRA_INVALID_ISSUE_KEY/);for(const row of [{...complete,fields:undefined},{...complete,fields:{resolution:{required:true,allowedValues:[]}}},{...complete,to:{id:'not-an-id'}}])await assert.rejects(readCommercialTransitions(cfg,'DEV-1',async()=>json({transitions:[row]})),/JIRA_INVALID_RESPONSE/);});

const binding={key:'DEV-42',issueId:'123',reference:'NXCASE-V1-'+'a'.repeat(64),category:'support'};
const detail={id:binding.issueId,key:binding.key,fields:{...issue.fields,summary:'NIXINX support '+binding.reference,project:{id:'10000',key:'DEV'},issuetype:{id:'10001'},customfield_10010:{requestType:{id:'1',serviceDeskId:'1',issueTypeId:'10001'}}}};
test('case detail reads exact immutable issue and returns minimal fields only',async()=>{
 const result=await readCommercialCaseDetail(cfg,binding,async(url,init)=>{
  assert.equal(url,'https://api.atlassian.com/ex/jira/550cce4c-1445-4d1a-bcdf-91128478241a/rest/api/3/issue/123?fields=summary,status,updated,project,issuetype,customfield_10010');
  assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');return json(detail);
 });
 assert.deepEqual(result,{key:'DEV-42',category:'support',state:'OPEN',updated:issue.fields.updated});
 assert.ok(!JSON.stringify(result).includes('private'));
});
test('detail denies mismatched immutable ID, key, metadata, reference and malformed status',async()=>{
 for(const row of [{...detail,id:'456'},{...detail,key:'DEV-43'},{...detail,fields:{...detail.fields,project:{id:'999',key:'DEV'}}},{...detail,fields:{...detail.fields,summary:'wrong'}},{...detail,fields:{...detail.fields,customfield_10010:{requestType:{id:'2',serviceDeskId:'1',issueTypeId:'10001'}}}},{...detail,fields:{...detail.fields,status:{id:'invalid'}}}])await assert.rejects(readCommercialCaseDetail(cfg,binding,async()=>json(row)),/JIRA_INVALID_RESPONSE/);
 await assert.rejects(readCommercialCaseDetail(cfg,{...binding,issueId:'../123'},()=>{throw Error('must not call')}),/JIRA_INVALID_BINDING/);
});
test('transition lookup accepts verified immutable ID only and performs GET',async()=>{
 const rows=await readCommercialTransitionsById(cfg,binding.issueId,async(url,init)=>{assert.match(url,/\/issue\/123\/transitions\?expand=transitions.fields$/);assert.equal(init.method,'GET');return json({transitions:[complete]});});
 assert.equal(rows[0].targetState,'DONE');
 await assert.rejects(readCommercialTransitionsById(cfg,'DEV-42',()=>{throw Error('must not call')}),/JIRA_INVALID_ISSUE_ID/);
});

test('pilot queries exact issue only, denies cursor, injection and unexpected Jira rows',async()=>{
 const v=await readCommercialQueue(cfg,undefined,async(_url,opt)=>{assert.equal(JSON.parse(opt.body).jql,'project = DEV AND key = DEV-1 ORDER BY updated DESC, key DESC');return json({issues:[issue],isLast:true});},'DEV-1');assert.equal(v.items.length,1);
 await assert.rejects(readCommercialQueue(cfg,'cursor',async()=>{throw Error('must not call');},'DEV-1'),/JIRA_INVALID_PILOT_SCOPE/);
 await assert.rejects(readCommercialQueue(cfg,undefined,async()=>json({issues:[issue],isLast:true}),'DEV-2'),/JIRA_INVALID_PILOT_SCOPE/);
 await assert.rejects(readCommercialQueue(cfg,undefined,async()=>{throw Error('must not call');},'DEV-1 OR project=OTHER'),/JIRA_INVALID_PILOT_SCOPE/);
});


const {executeCommercialTransitionCandidate:execute}=m.exports;
const start={id:'11',name:'Comenzar',to:{id:'3'},hasScreen:false,isAvailable:true,fields:{}};
const intent={transitionId:'11',expectedState:'OPEN',expectedUpdated:issue.fields.updated};
const changed={...detail,fields:{...detail.fields,status:{id:'3',name:'En curso'},updated:'2026-11-28T20:01:00.000Z'}};
test('unmounted transition candidate writes one exact authorized screen-free transition and verifies Jira readback',async()=>{
 const calls=[];let approvals=0;
 const v=await execute(cfg,binding,intent,async()=>{approvals++;return true},async(url,opt)=>{
  calls.push(opt.method);
  if(calls.length===2)return json({transitions:[start]});
  if(opt.method==='POST'){
   assert.match(url,/\/issue\/123\/transitions$/);assert.deepEqual(JSON.parse(opt.body),{transition:{id:'11'}});assert.equal(approvals,2);return new Response(null,{status:204});
  }
  return json(calls.length===5?changed:detail);
 });
 assert.deepEqual(calls,['GET','GET','GET','POST','GET']);assert.equal(v.status,'APPLIED');assert.equal(v.record.state,'IN_PROGRESS');
});
test('write denial, stale detail, unavailable or screened transition produce no Jira mutation',async()=>{
 let calls=0;assert.equal((await execute(cfg,binding,intent,async()=>false,async()=>{calls++;throw Error('unexpected')})).status,'DENIED');assert.equal(calls,0);
 for(const rows of [[],[complete],[{...start,isAvailable:false}],[{...start,to:{id:'999'}}]]){
  calls=0;assert.equal((await execute(cfg,binding,intent,async()=>true,async(_u,o)=>{assert.equal(o.method,'GET');return json(++calls===1?detail:{transitions:rows});})).status,'DENIED');assert.equal(calls,2);
 }
 calls=0;assert.equal((await execute(cfg,binding,intent,async()=>true,async()=>{calls++;return json(changed)})).status,'STALE');assert.equal(calls,1);
 let approvals=0;calls=0;assert.equal((await execute(cfg,binding,intent,async()=>++approvals===1,async(_u,o)=>{assert.equal(o.method,'GET');return json(++calls===2?{transitions:[start]}:detail)})).status,'DENIED');assert.equal(calls,3);
});
test('ambiguous POST or readback never retries a transition',async()=>{
 for(const scenario of ['timeout','http','unchanged']){
  let writes=0,calls=0;
  const v=await execute(cfg,binding,intent,async()=>true,async(_u,o)=>{
   calls++;if(calls===2)return json({transitions:[start]});
   if(o.method==='POST'){writes++;if(scenario==='timeout')throw Error('ambiguous');return new Response(null,{status:scenario==='http'?500:204});}
   return json(detail);
  });assert.equal(v.status,'REVIEW');assert.equal(writes,1);
 }
});

 test('pilot expected target checked before POST',async()=>{let calls=0;const v=await execute(cfg,binding,{...intent,expectedTargetState:'DONE'},async()=>true,async(_u,o)=>{assert.equal(o.method,'GET');return json(++calls===1?detail:{transitions:[start]});});assert.equal(v.status,'DENIED');assert.equal(calls,2);});

 test('stable reservation failure prevents POST even with fresh metadata and authorization',async()=>{let calls=0,reservations=0;const v=await execute(cfg,binding,intent,async()=>true,async(_u,o)=>{assert.equal(o.method,'GET');return json(++calls===2?{transitions:[start]}:detail)},async()=>{reservations++;return false});assert.equal(v.status,'REVIEW');assert.equal(calls,3);assert.equal(reservations,1);});

test('authorization is rechecked after durable reservation; expiry or revocation prevents POST without releasing the intent',async()=>{
 for(const allowed of [false,true]){
  let calls=0,approvals=0,reservations=0,writes=0,active=true;
  const v=await execute(cfg,binding,intent,async()=>{approvals++;return active;},async(_u,o)=>{
   calls++;
   if(calls===2)return json({transitions:[start]});
   if(o.method==='POST'){writes++;assert.equal(approvals,3);assert.equal(reservations,1);return new Response(null,{status:204});}
   return json(writes?changed:detail);
  },async()=>{reservations++;active=allowed;return true;});
  assert.equal(v.status,allowed?'APPLIED':'DENIED');assert.equal(writes,allowed?1:0);assert.equal(reservations,1);assert.equal(approvals,3);assert.equal(calls,allowed?5:3);
 }
});

test('exact synthetic close sends only approved resolution and verifies it from Jira',async()=>{
 const lead={...binding,key:'DEV-2',category:'lead'};
 const before={...changed,key:lead.key,fields:{...changed.fields,summary:'NIXINX lead '+lead.reference}};
 const meta={...complete,fields:{resolution:{...complete.fields.resolution,operations:['set']}}};
 const close={transitionId:'21',expectedState:'IN_PROGRESS',expectedUpdated:before.fields.updated,expectedTargetState:'DONE',expectedResolutionId:'10000'};
 const after={...before,fields:{...before.fields,status:{id:'10000',name:'Finalizada'},updated:'2026-11-28T20:02:00.000Z',resolution:{id:'10000'}}};
 for(const scenario of ['ok','wrong-resolution','wrong-option','missing-set','extra-required']){
  let calls=0,writes=0;
  const result=await execute(cfg,lead,close,async()=>true,async(url,opt)=>{
   calls++;
   if(calls===2){
    const fields=structuredClone(meta.fields);
    if(scenario==='wrong-option')fields.resolution.allowedValues=[{id:'10001',name:"Won't Do"}];
    if(scenario==='missing-set')delete fields.resolution.operations;
    if(scenario==='extra-required')fields.comment={required:true};
    return json({transitions:[{...meta,fields}]});
   }
   if(opt.method==='POST'){writes++;assert.deepEqual(JSON.parse(opt.body),{transition:{id:'21'},fields:{resolution:{id:'10000'}}});return new Response(null,{status:204});}
   if(writes){assert.match(url,/,resolution$/);return json(scenario==='wrong-resolution'?{...after,fields:{...after.fields,resolution:{id:'10001'}}}:after);}
   return json(before);
  },async()=>true);
  assert.equal(result.status,scenario==='ok'?'APPLIED':scenario==='wrong-resolution'?'REVIEW':'DENIED');assert.equal(writes,['ok','wrong-resolution'].includes(scenario)?1:0);
 }
 for(const patch of [{expectedResolutionId:'10001'},{expectedState:'OPEN'},{transitionId:'31'}])assert.equal((await execute(cfg,lead,{...close,...patch},async()=>true,async()=>{throw Error('unexpected read')})).status,'DENIED');
});

// CRM-E02 candidate, using isolated options and an explicit per-case policy.
const fixtureStageLabels = Object.fromEntries(
 ['prospect','contact','opportunity','proposal','client','not_converted'].map(stage =>
  [stage, 'nixinx-crm-stage-fixture-' + stage.replace('_','-')])
);
test('commercial stage comes only from the explicit label mapping', () => {
 const mapping = createCommercialStageMapping(fixtureStageLabels);
 for (const stage of Object.keys(fixtureStageLabels)) {
  assert.equal(mapping.read(['regional', fixtureStageLabels[stage]]), stage);
 }
 assert.equal(mapping.read(['DONE','lead','client']), null);
 assert.equal(mapping.read([]), null);
 assert.throws(() => mapping.read(null), /UNAVAILABLE/);
 for (const labels of [
  ['nixinx-crm-stage-unknown'], [fixtureStageLabels.client.toUpperCase()],
  [fixtureStageLabels.client, fixtureStageLabels.contact], [fixtureStageLabels.client,fixtureStageLabels.client]
 ]) assert.throws(() => mapping.read(labels), /UNAVAILABLE/);
 for (const invalid of [undefined, {}, {...fixtureStageLabels, contact:fixtureStageLabels.client},
  {...fixtureStageLabels, prospect:'customer'}, {...fixtureStageLabels, closed:'extra'}]) {
  assert.throws(() => createCommercialStageMapping(invalid), /MAPPING_INVALID/);
 }
});
test('stage plan preserves other labels and the Jira workflow and requires the expected stage and target authority', () => {
 const mapping = createCommercialStageMapping(fixtureStageLabels);
 const labels = Object.freeze(['region-east',fixtureStageLabels.prospect,'existing-tag']);
 const change = {labels, expected:'prospect', target:'contact', allowedTargets:['contact']};
 assert.deepEqual(mapping.plan(change), {
  status:'PLANNED', update:{labels:[{remove:fixtureStageLabels.prospect},{add:fixtureStageLabels.contact}]}
 });
 assert.deepEqual(mapping.plan({...change, labels:['region-east'], expected:null}), {
  status:'PLANNED', update:{labels:[{add:fixtureStageLabels.contact}]}
 });
 assert.deepEqual(mapping.plan({...change, expected:'proposal'}), {status:'CONFLICT'});
 assert.deepEqual(mapping.plan({...change, labels:[fixtureStageLabels.contact]}), {status:'CONFLICT'});
 assert.deepEqual(mapping.plan({...change, expected:'contact', labels:[fixtureStageLabels.contact]}), {status:'UNCHANGED'});
 for (const denied of [{allowedTargets:[]},{allowedTargets:undefined},{target:'DONE'},{target:'client'}]) {
  assert.deepEqual(mapping.plan({...change,...denied}), {status:'DENIED'});
 }
 assert.throws(() => mapping.plan({...change, labels:['nixinx-crm-stage-unmapped']}), /UNAVAILABLE/);
});


test('stage readback requires the expected Jira issue id and a single mapped target', () => {
 const mapping = createCommercialStageMapping(fixtureStageLabels);
 const issue = {id:'10001', fields:{labels:['regional',fixtureStageLabels.contact]}};
 const expected = {issueId:'10001', target:'contact', issue};
 assert.equal(mapping.matchesReadback(expected), true);
 for (const patch of [{issueId:'10002'}, {target:'client'}, {target:null}, {issue:null}]) {
  assert.equal(mapping.matchesReadback({...expected, ...patch}), false);
 }
 for (const labels of [[], ['regional'], [fixtureStageLabels.prospect]]) {
  assert.equal(mapping.matchesReadback({...expected, issue:{...issue, fields:{labels}}}), false);
 }
 for (const labels of [null, [fixtureStageLabels.contact, fixtureStageLabels.prospect]]) {
  assert.throws(() => mapping.matchesReadback({...expected, issue:{...issue, fields:{labels}}}), /UNAVAILABLE/);
 }
});
