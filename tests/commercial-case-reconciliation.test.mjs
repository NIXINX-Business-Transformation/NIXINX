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
const {findCommercialCaseEvidence:find}=load('commercial-case-reconciliation.ts',{'./commercial-case-intake':intake});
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


test('synthetic pilot only: missing point metadata requires unique positive filtered JSM evidence',async()=>{
 const pilotSource={collection:'marketing_leads',id:'fixture0000000000000',kind:'lead'};
 const p=intake.describeCommercialCase(pilotSource);
 const pilotRow={...row,fields:{...row.fields,summary:p.summary}};
 const saved=process.env.CRM_PILOT_CASE;
 process.env.CRM_PILOT_CASE='DEV-12:'+pilotSource.id;
 try{
  const partial={issueKey:'DEV-12',issueId:'123',serviceDeskId:'1'};
  const full={...partial,requestTypeId:'1'};
  const page=values=>({start:0,size:values.length,isLastPage:true,values});
  let calls=0;
  const invoke=async(point,filtered)=>{calls=0;return find(cfg,pilotSource,async(url,opt)=>{
   if(++calls===1)return json({isLast:true,issues:[pilotRow]});
   if(calls===2)return json(point);
   const u=new URL(url);assert.equal(opt.method,'GET');assert.equal(opt.body,undefined);
   assert.equal(u.pathname.endsWith('/rest/servicedeskapi/request'),true);
   assert.deepEqual(Object.fromEntries(u.searchParams),{serviceDeskId:'1',requestTypeId:'1',searchTerm:p.reference,start:'0',limit:'2'});
   return json(filtered);
  });};
  assert.equal((await invoke(partial,page([full]))).status,'CANDIDATE');assert.equal(calls,3);
  for(const bad of [page([]),page([full,full]),{...page([full]),isLastPage:false},page([partial]),page([{...full,requestTypeId:'2'}]),page([{...full,issueId:'999'}]),page([{...full,issueKey:'DEV-99'}])]){
   assert.equal((await invoke(partial,bad)).status,'REVIEW');assert.equal(calls,3);
  }
  for(const bad of [{...partial,requestTypeId:'2'},{...partial,requestType:null},{...partial,serviceDeskId:'2'}]){assert.equal((await invoke(bad,page([full]))).status,'REVIEW');assert.equal(calls,2);}
  delete process.env.CRM_PILOT_CASE;assert.equal((await invoke(partial,page([full]))).status,'REVIEW');assert.equal(calls,2);
 }finally{if(saved===undefined)delete process.env.CRM_PILOT_CASE;else process.env.CRM_PILOT_CASE=saved;}
});
