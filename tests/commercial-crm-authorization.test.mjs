import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
import * as policy from '../lib/crm-protocol/operator-policy.mjs';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-crm-authorization.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'12345'};
const source={collection:'marketing_leads',id:'fixture',kind:'lead'},data={jiraCase:{issueKey:'DEV-42'}};
function fixture(){
 const calls=[],cfg={identity,rows:[{...identity,active:true,role:'commercial-operator',readOperations:['queue.read','case.read','case.transitions.read'],readSourceCategories:['lead']}],allow:true};
 const cred={getAccessToken:async()=>{throw Error('no live access');}};
 const deps={'server-only':{},'./commercial-crm-wif':{createCommercialCrmCredential(o){calls.push(['credential',o]);return cred;}},
 './commercial-crm-identity':{createCommercialCrmVerifiers(o){calls.push(['verifiers',o.credential===cred]);return {verifyWorkloadProof:async()=>null,verifyOperatorProof:async()=>cfg.identity};}},
 './private-operator-registry':{createPrivateOperatorRegistryReader(){return async()=>{calls.push('registry');return policy.validatePrivateOperatorRegistry(cfg.rows);};}},
 './crm-protocol/operator-policy.mjs':policy};
 const m={exports:{}};new Function('module','exports','require',src)(m,m.exports,k=>deps[k]??require(k));
 const options={enabled:true,privacyVerified:true,authorizeOriginalSource:async input=>{calls.push(['source',input.operation,input.key]);return cfg.allow;}};
 return {create:m.exports.createCommercialCrmAuthorization,calls,cfg,options};
}
test('fails before credential construction without privacy, enable or source policy',()=>{
 for(const change of [{enabled:false},{privacyVerified:false},{authorizeOriginalSource:null}]){
  const f=fixture();assert.throws(()=>f.create({...f.options,...change}),/CRM_RECEIVER_AUTH_DISABLED/);assert.deepEqual(f.calls,[]);
 }
});
test('fixed independent credential, verified request identity and one registry snapshot',async()=>{
 const f=fixture(),a=f.create(f.options),r=a.beginRequest();
 assert.deepEqual(f.calls,[['credential',{enabled:true}],['verifiers',true]]);
 assert.equal(await r.authorizeQueueSource(identity,source,data),false);
 await assert.rejects(r.loadCommercialOperators(),/CRM_OPERATOR_NOT_VERIFIED/);
 const i=await r.verifyOperatorProof('fixture.token');
 assert.equal(await r.verifyOperatorProof('fixture.token'),null);
 assert.equal(await r.authorizeCaseOperation({identity:i,operation:'case.read',key:'DEV-42'}),true);
 assert.equal(await r.authorizeQueueSource(i,source,data),true);
 assert.equal(await r.authorizeCaseRead(i,source,data),true);
 assert.equal(await r.authorizeTransitionRead(i,source,data),true);
 assert.equal(f.calls.filter(x=>x==='registry').length,1);
 assert.equal(await r.authorizeQueueSource({...i},source,data),false);
 const r2=a.beginRequest();assert.equal(await r2.authorizeQueueSource(i,source,data),false);
 f.cfg.rows=[{...f.cfg.rows[0],active:false}];const j=await r2.verifyOperatorProof('fixture.token');
 assert.equal(await r2.authorizeQueueSource(j,source,data),false);
});
test('category, operation, key, original source policy and invalid registry are independent gates',async()=>{
 for(const change of ['category','operation','key','original','registry','unverified']){
  const f=fixture();
  if(change==='operation')f.cfg.rows[0].readOperations=['queue.read'];
  if(change==='registry')f.cfg.rows=[f.cfg.rows[0],f.cfg.rows[0]];
  if(change==='original')f.cfg.allow=false;
  if(change==='unverified')f.cfg.identity=null;
  const r=f.create(f.options).beginRequest(),i=await r.verifyOperatorProof('fixture.token');
  const s=change==='category'?{...source,kind:'consultation'}:source,d=change==='key'?{jiraCase:{issueKey:'OTHER-1'}}:data;
  assert.equal(await r.authorizeCaseRead(i,s,d),false);
  assert.equal(f.calls.filter(x=>Array.isArray(x)&&x[0]==='source').length,change==='original'?1:0);
 }
});
