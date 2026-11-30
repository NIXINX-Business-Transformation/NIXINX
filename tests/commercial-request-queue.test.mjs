import test from 'node:test';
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
