import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
function load(file,deps={}){
 const code=ts.transpileModule(fs.readFileSync(new URL('../lib/'+file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};new Function('module','exports','require',code)(m,m.exports,k=>deps[k]??require(k));return m.exports;
}
const intake=load('commercial-case-intake.ts');
const {findCommercialCaseEvidence:find}=load('commercial-case-reconciliation.ts',{'./commercial-case-intake':intake,'./commercial-request-queue':load('commercial-request-queue.ts')});
const cfg={enabled:true,projectKey:'DEV',cloudId:'550cce4c-1445-4d1a-bcdf-91128478241a',authorization:'Bearer fixture'};
const src={collection:'commercial_support_requests',id:'a'.repeat(64),kind:'support'};
const expected=intake.describeCommercialCase(src);
const row={key:'DEV-12',id:'123',fields:{summary:expected.summary,project:{key:'DEV',id:'10000'},issuetype:{id:'10001'},customfield_10010:{requestType:{id:1,serviceDeskId:1,issueTypeId:10001}}}};
const result={issueKey:'DEV-12',issueId:'123',serviceDeskId:'1',requestTypeId:'1'};
const json=x=>new Response(JSON.stringify(x));
test('only exact single match and independent JSM read produce candidate; no write',async()=>{
 let calls=0;
 const send=async(url,opt)=>{
  assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  calls++;
  if(calls===1){assert.equal(opt.method,'POST');assert.ok(url.endsWith('/rest/api/3/search/jql'));const p=JSON.parse(opt.body);assert.ok(p.jql.startsWith('project = DEV AND summary ~'));assert.ok(p.jql.includes(expected.reference));assert.ok(!opt.body.includes(src.id));return json({isLast:true,issues:[row]});}
  assert.equal(opt.method,'GET');assert.ok(url.endsWith('/rest/servicedeskapi/request/DEV-12?expand=serviceDesk&expand=requestType'));assert.equal(opt.body,undefined);return json(result);
 };
 assert.deepEqual(await find(cfg,src,send),{status:'CANDIDATE',issueKey:'DEV-12',issueId:'123',reference:expected.reference});assert.equal(calls,2);
});
test('missing, partial, duplicate, mismatched project/summary/type remain review',async()=>{
 const altered=patch=>({...row,fields:{...row.fields,...patch}});
 for(const page of [{isLast:true,issues:[]},{isLast:false,issues:[row],nextPageToken:'more'},{isLast:true,issues:[row,row]}, {isLast:true,issues:[altered({summary:'another'})]}, {isLast:true,issues:[altered({project:{key:'DEV',id:'2'}})]},{isLast:true,issues:[altered({customfield_10010:{requestType:{id:2,serviceDeskId:1,issueTypeId:10001}}})]}]){
  let calls=0;assert.deepEqual(await find(cfg,src,async()=>{calls++;return json(page);}),{status:'REVIEW'});assert.equal(calls,1);
 }
});
test('remote errors or conflicting JSM identity never return candidate; disabled makes no call',async()=>{
 for(const response of [new Response('',{status:429}),json({...result,issueId:'999'}),json({...result,serviceDeskId:'2'}),json({...result,requestTypeId:'2'})]){
  let calls=0;assert.deepEqual(await find(cfg,src,async()=>++calls===1?json({isLast:true,issues:[row]}):response),{status:'REVIEW'});assert.equal(calls,2);
 }
 await assert.rejects(find({...cfg,enabled:false},src,async()=>{throw Error('unexpected');}),/JIRA_NOT_CONFIGURED/);
});

test('accept consistent flat or nested JSM metadata; require both desk and type evidence',async()=>{
 const flat={issueKey:'DEV-12',issueId:'123',serviceDeskId:'1',requestTypeId:'1'};
 const nested={issueKey:'DEV-12',issueId:'123',serviceDesk:{id:1},requestType:{id:1}};
 for(const v of [flat,nested,{...flat,...nested}]){
  let calls=0;assert.equal((await find(cfg,src,async()=>++calls===1?json({isLast:true,issues:[row]}):json(v))).status,'CANDIDATE');
 }
 for(const v of [{...flat,requestType:{id:'2'}},{...nested,requestTypeId:'2'},{...flat,serviceDesk:{id:2}},{...nested,serviceDeskId:2},{...flat,requestType:{}},{...flat,requestType:null},{...flat,requestTypeId:undefined},{...flat,serviceDeskId:undefined},{...flat,requestTypeId:true}]){
  let calls=0;assert.deepEqual(await find(cfg,src,async()=>++calls===1?json({isLast:true,issues:[row]}):json(v)),{status:'REVIEW'});
 }
});

test('requests explicit JSM expansions when default representation omits request type',async()=>{
 let calls=0;
 const got=await find(cfg,src,async(url,opt)=>{
  if(++calls===1)return json({isLast:true,issues:[row]});
  assert.equal(opt.method,'GET');
  const parsed=new URL(url);assert.deepEqual(parsed.searchParams.getAll('expand'),['serviceDesk','requestType']);
  return json({issueKey:'DEV-12',issueId:'123',serviceDesk:{id:'1'},requestType:{id:'1',serviceDeskId:'1',issueTypeId:'10001'}});
 });
 assert.equal(got.status,'CANDIDATE');assert.equal(calls,2);
});


test('synthetic pilot only: exact JSM identity plus explicit request-type and desk readback',async()=>{
 const pilotSource={collection:'marketing_leads',id:'fixture0000000000000',kind:'lead'};
 const p=intake.describeCommercialCase(pilotSource);
 const pilotRow={...row,fields:{...row.fields,summary:p.summary}};
 const saved=process.env.CRM_PILOT_CASE;
 process.env.CRM_PILOT_CASE='DEV-12:'+pilotSource.id;
 try{
  const partial={issueKey:'DEV-12',issueId:'123',serviceDeskId:'1'};
  const altered=patch=>({...pilotRow,fields:{...pilotRow.fields,...patch}});
  let calls=0;
  const invoke=async(point,exact)=>{calls=0;return find(cfg,pilotSource,async(url,opt)=>{
   if(++calls===1)return json({isLast:true,issues:[pilotRow]});
   if(calls===2)return json(point);
   const u=new URL(url);assert.equal(opt.method,'GET');assert.equal(opt.body,undefined);
   assert.equal(u.pathname.endsWith('/rest/api/3/issue/123'),true);
   assert.equal(u.searchParams.get('fields'),'summary,project,issuetype,customfield_10010');
   return exact instanceof Response?exact:json(exact);
  });};
  assert.equal((await invoke(partial,pilotRow)).status,'CANDIDATE');assert.equal(calls,3);
  assert.equal((await invoke({issueKey:'DEV-12',issueId:'123',serviceDesk:{id:1}},pilotRow)).status,'CANDIDATE');assert.equal(calls,3);
  assert.equal((await invoke({issueKey:'DEV-12',issueId:'123'},pilotRow)).status,'CANDIDATE');assert.equal(calls,3);
  assert.equal((await invoke({issueKey:'DEV-12',issueId:'123',requestTypeId:'1'},pilotRow)).status,'CANDIDATE');assert.equal(calls,3);
  for(const bad of [null,{...pilotRow,key:'DEV-99'},{...pilotRow,id:'999'},altered({summary:'different'}),altered({project:{key:'DEV',id:'2'}}),altered({issuetype:{id:'2'}}),altered({customfield_10010:undefined}),altered({customfield_10010:{requestType:{id:2,serviceDeskId:1,issueTypeId:10001}}}),altered({customfield_10010:{requestType:{id:1,serviceDeskId:2,issueTypeId:10001}}}),altered({customfield_10010:{requestType:{id:1,serviceDeskId:1,issueTypeId:2}}}),new Response('',{status:403})]){
   assert.equal((await invoke(partial,bad)).status,'REVIEW');assert.equal(calls,3);
  }
  for(const bad of [{...partial,requestTypeId:'2'},{...partial,requestType:null},{...partial,serviceDeskId:'2'},{issueKey:'DEV-12',issueId:'123',serviceDesk:null},{issueKey:'DEV-12',issueId:'123',requestTypeId:'2'},{...partial,issueId:'999'},{...partial,serviceDesk:{id:2}}]){
   assert.equal((await invoke(bad,pilotRow)).status,'REVIEW');assert.equal(calls,2);
  }
  delete process.env.CRM_PILOT_CASE;assert.equal((await invoke(partial,pilotRow)).status,'REVIEW');assert.equal(calls,2);
 }finally{if(saved===undefined)delete process.env.CRM_PILOT_CASE;else process.env.CRM_PILOT_CASE=saved;}
});

test('scoped read starts independent JSM and exact proofs together; both must agree',async()=>{
 const source={collection:'marketing_leads',id:'fixture0000000000000',kind:'lead'};
 const pilotRow={...row,fields:{...row.fields,summary:intake.describeCommercialCase(source).summary}};
 const previous=process.env.CRM_PILOT_CASE;process.env.CRM_PILOT_CASE='DEV-12:'+source.id;
 try{
  for(const scenario of ['valid','wrong-exact','wrong-jsm']){
   let releaseJsm,startedExact=false;
   const jsmGate=new Promise(resolve=>{releaseJsm=resolve;});
   const calls=[];
   const result=await find(cfg,source,async(url,opt)=>{
    calls.push(url);
    if(opt.method==='POST')return json({isLast:true,issues:[pilotRow]});
    if(url.includes('/servicedeskapi/')){
     await jsmGate;
     return json({issueKey:'DEV-12',issueId:'123',serviceDeskId:scenario==='wrong-jsm'?'2':'1'});
    }
    startedExact=true;releaseJsm();
    return json(scenario==='wrong-exact'?{...pilotRow,id:'999'}:pilotRow);
   },true);
   assert.equal(startedExact,true);assert.equal(calls.length,3);
   assert.equal(result.status,scenario==='valid'?'CANDIDATE':'REVIEW');
  }
 }finally{if(previous===undefined)delete process.env.CRM_PILOT_CASE;else process.env.CRM_PILOT_CASE=previous;}
});


test('only requested scoped immutable proof may carry validated before-state for transitions',async()=>{
 const source={collection:'marketing_leads',id:'fixture0000000000000',kind:'lead'};
 const pilotRow={...row,fields:{...row.fields,summary:intake.describeCommercialCase(source).summary,status:{id:'10000'},updated:'2026-12-01T05:36:26.073Z'}};
 const previous=process.env.CRM_PILOT_CASE;process.env.CRM_PILOT_CASE='DEV-12:'+source.id;
 try{
  for(const scenario of ['valid','missing-state','unknown-state','wrong-id','not-requested']){
   const exact={...pilotRow,fields:{...pilotRow.fields}};
   if(scenario==='missing-state')delete exact.fields.status;
   if(scenario==='unknown-state')exact.fields.status={id:'999999'};
   if(scenario==='wrong-id')exact.id='999';
   const got=await find(cfg,source,async(url,opt)=>{
    if(opt.method==='POST')return json({isLast:true,issues:[pilotRow]});
    if(url.includes('/servicedeskapi/'))return json(result);
    assert.equal(new URL(url).searchParams.get('fields'),'summary,project,issuetype,customfield_10010'+(scenario==='not-requested'?'':',status,updated'));
    return json(exact);
   },true,scenario!=='not-requested');
   if(scenario==='wrong-id'){assert.equal(got.status,'REVIEW');continue;}
   assert.equal(got.status,'CANDIDATE');
   if(scenario==='valid')assert.deepEqual(got.record,{key:'DEV-12',category:'lead',state:'DONE',updated:'2026-12-01T05:36:26.073Z'});
   else assert.equal(got.record,undefined);
  }
 }finally{if(previous===undefined)delete process.env.CRM_PILOT_CASE;else process.env.CRM_PILOT_CASE=previous;}
});
