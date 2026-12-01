import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {Timestamp} from 'firebase-admin/firestore';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-crm-transport-store.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const m={exports:{}};new Function('module','exports','require',src)(m,m.exports,k=>k==='firebase-admin/firestore'?{...require(k),getFirestore:app=>app.db}:require(k));
const {createCrmTransportStore}=m.exports;
const identity={projectId:'nixinx-crm',uid:'fixture',issuer:'https://accounts.google.com',subject:'1234'};
const nonce={workloadSubject:'111101632702108899366',requestId:'12345678-1234-4123-8123-123456789abc',expiresAt:1066};
function fixture(){
 let time=1000,tail=Promise.resolve(),transactions=0,reads=0,creates=0,createHook=undefined;
 const records=new Map();
 const snap=id=>({exists:records.has(id),data:()=>records.get(id)});
 const create=(id,data)=>{if(records.has(id))throw Error('exists');records.set(id,data)};
 const db={collection:name=>{assert.equal(name,'commercial_crm_transport_state');return {doc:id=>({id,get:async()=>{reads++;return snap(id)},create:async data=>{creates++;create(id,data);if(createHook)await createHook()}})}},runTransaction(fn){transactions++;const p=tail.then(()=>fn({get:async ref=>snap(ref.id),create:(ref,data)=>create(ref.id,data),update:(ref,data)=>records.set(ref.id,{...records.get(ref.id),...data})}));tail=p.catch(()=>{});return p;}};
 const app={options:{projectId:'nixinx-bt'},db};
 const opts={app,approved:true,clock:()=>time};
 return {app,opts,records,store:createCrmTransportStore(opts),setTime:t=>{time=t},setCreateHook:hook=>{createHook=hook},counts:()=>({transactions,reads,creates})};
}
test('explicit configuration and correct database required',()=>{
 const f=fixture();assert.throws(()=>createCrmTransportStore({...f.opts,approved:false}));assert.throws(()=>createCrmTransportStore({...f.opts,app:{...f.app,options:{projectId:'other'}}}));
});
test('atomic reservation across instances and bounded expiration, no raw proof persisted',async()=>{
 const f=fixture(),other=createCrmTransportStore(f.opts);
 assert.deepEqual(await Promise.all([f.store.reserveOnce(nonce),other.reserveOnce(nonce)]),[true,false]);
 assert.deepEqual(f.counts(),{transactions:0,reads:0,creates:2});
 assert.equal(await f.store.reserveOnce({...nonce,workloadSubject:'other'}),false);
 assert.equal(await f.store.reserveOnce({...nonce,expiresAt:1073}),false);
 assert.equal(f.records.size,1);assert.deepEqual(Object.keys([...f.records.values()][0]).sort(),['expiresAt','kind','version']);
 f.setTime(1067);assert.equal(await f.store.reserveOnce(nonce),false);
});
test('opaque cursor is bound to full identity and expires without relying on TTL deletion',async()=>{
 const f=fixture(),cursor=await f.store.issueCursor({identity,upstreamToken:'jira-fixture'});
 assert.match(cursor,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(cursor,'jira-fixture');
 assert.equal(await f.store.resolveCursor({identity,cursor}),'jira-fixture');
 for(const change of [{uid:'other'},{subject:'999'},{projectId:'other'}])assert.equal(await f.store.ownsCursor({identity:{...identity,...change},cursor}),false);
 assert.equal(await f.store.resolveCursor({identity,cursor:'arbitrary'}),null);
 assert.ok(!JSON.stringify([...f.records.entries()]).includes('"uid"'));
 f.setTime(1300);assert.equal(await f.store.resolveCursor({identity,cursor}),null);
});
test('malformed stored state and storage failure deny or propagate to fail-closed receiver',async()=>{
 const f=fixture(),cursor=await f.store.issueCursor({identity,upstreamToken:'jira-fixture'});
 const row=[...f.records.values()][0];row.expiresAt=Timestamp.fromMillis(999000);
 assert.equal(await f.store.ownsCursor({identity,cursor}),false);
 await assert.rejects(f.store.issueCursor({identity,upstreamToken:'bad\nvalue'}));
});

test('stable pilot reservation is one-shot across instances, records pseudonymous attribution and finalizes once',async()=>{
 const f=fixture(),other=createCrmTransportStore(f.opts),input={identity,reference:'NXCASE-V1-'+'a'.repeat(64),expiresAt:2000};
 assert.deepEqual(await Promise.all([f.store.reservePilotTransition(input),other.reservePilotTransition(input)]),[true,false]);
 assert.equal(await other.reservePilotTransition({...input,identity:{...identity,uid:'different'}}),false);
 assert.equal(await f.store.finalizePilotTransition({...input,identity:{...identity,uid:'different'},status:'APPLIED'}),false);
 assert.equal(await f.store.finalizePilotTransition({...input,status:'APPLIED'}),true);
 assert.equal(await f.store.finalizePilotTransition({...input,status:'REVIEW'}),false);
 const row=[...f.records.values()][0];assert.equal(row.status,'APPLIED');assert.match(row.ownerHash,/^[a-f0-9]{64}$/);
 assert.equal(f.records.size,1);assert.doesNotMatch(JSON.stringify(row),/fixture|NXCASE|subject/);
 f.setTime(2001);assert.equal(await f.store.reservePilotTransition({...input,expiresAt:2100}),false);
});

test('closure requires prior APPLIED intent of same operator and reserves separately once',async()=>{
 const f=fixture(),input={identity,reference:'NXCASE-V1-'+'a'.repeat(64),expiresAt:2000};
 const close={...input,transitionId:'21'};
 assert.equal(await f.store.reservePilotTransition(close),false);
 assert.equal(await f.store.reservePilotTransition(input),true);
 assert.equal(await f.store.reservePilotTransition(close),false);
 assert.equal(await f.store.finalizePilotTransition({...input,status:'APPLIED'}),true);
 assert.equal(await f.store.reservePilotTransition({...close,identity:{...identity,uid:'other'}}),false);
 assert.deepEqual(await Promise.all([f.store.reservePilotTransition(close),f.store.reservePilotTransition(close)]),[true,false]);
 assert.equal(f.records.size,2);assert.equal(await f.store.finalizePilotTransition({...close,status:'APPLIED'}),true);
 assert.equal(await f.store.finalizePilotTransition({...close,status:'REVIEW'}),false);
 assert.equal(await f.store.reservePilotTransition({...input,transitionId:'31'}),false);
});


test('nonce create denies delayed expiry and uncertain commit without releasing consumed reservation',async()=>{
 const f=fixture();f.setCreateHook(async()=>{f.setTime(1066)});
 assert.equal(await f.store.reserveOnce(nonce),false);assert.equal(f.records.size,1);
 assert.equal(await f.store.reserveOnce(nonce),false);assert.deepEqual(f.counts(),{transactions:0,reads:0,creates:1});
 const uncertain=fixture();uncertain.setCreateHook(async()=>{throw Error('ambiguous commit')});
 assert.equal(await uncertain.store.reserveOnce(nonce),false);assert.equal(uncertain.records.size,1);
 uncertain.setCreateHook(undefined);assert.equal(await uncertain.store.reserveOnce(nonce),false);assert.equal(uncertain.records.size,1);
 assert.deepEqual(uncertain.counts(),{transactions:0,reads:0,creates:2});
});
