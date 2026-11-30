import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {Timestamp} from 'firebase-admin/firestore';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../app/api/internal/crm-transport-probe/route.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const host='nixinx-fixture-nixinx-projects.vercel.app';
function fixture(){
 const env={VERCEL:'1',VERCEL_ENV:'production',VERCEL_URL:host,FIREBASE_PROJECT_ID:'nixinx-bt',FIREBASE_CLIENT_EMAIL:'firebase-adminsdk-fbsvc@nixinx-bt.iam.gserviceaccount.com',FIREBASE_PRIVATE_KEY:'fixture'};
 let row,ops=0,id,deleted=false;
 const updateTime=Timestamp.fromMillis(1000);
 const snap=()=>({exists:!!row,data:()=>row,updateTime});
 const db={collection(name){assert.equal(name,'commercial_crm_transport_state');return {doc(key){id=key;return {get:async()=>snap(),delete:async p=>{assert.equal(p.lastUpdateTime,updateTime);row=undefined;deleted=true;}}},where(field,op,key){assert.equal(key,id);return {limit:()=>({get:async()=>({size:row?1:0,docs:row?[{id,data:()=>row}]:[]})})}}}},runTransaction:async fn=>fn({get:async()=>snap(),create:(ref,data)=>{ops++;row=data;}})};
 const deps={'firebase-admin/app':{cert:x=>x,getApps:()=>[],initializeApp:options=>({options})},'firebase-admin/firestore':{...require('firebase-admin/firestore'),getFirestore:()=>db}};
 const m={exports:{}};new Function('module','exports','require','process','Date',src)(m,m.exports,k=>deps[k]??require(k),{env},class extends Date{static now(){return Date.parse('2026-11-30T17:00:00Z')}});
 const request=(h=host,origin='https://'+h,method='POST',marker='run-once')=>new Request('https://'+h+'/api/internal/crm-transport-probe',{method,headers:{host:h,origin,'x-nx-crm-probe':marker}});
 return {route:m.exports,env,request,ops:()=>ops,deleted:()=>deleted};
}
test('custom domain, wrong origin, preview and wrong marker cannot write',async()=>{
 const f=fixture();
 for(const req of [f.request('nixinx.com'),f.request(host,'https://other.invalid'),f.request(host,'https://'+host,'POST','wrong')])assert.equal((await f.route.POST(req)).status,404);
 f.env.VERCEL_ENV='preview';assert.equal((await f.route.POST(f.request())).status,404);assert.equal(f.ops(),0);
});
test('GET is read-free and successful POST creates one synthetic nonce and deletes it',async()=>{
 const f=fixture();assert.equal((await f.route.GET(f.request(host,'https://'+host,'GET'))).status,200);assert.equal(f.ops(),0);
 const res=await f.route.POST(f.request());assert.equal(res.status,200);assert.equal((await res.json()).status,'PASS');assert.equal(f.ops(),1);assert.equal(f.deleted(),true);
});
test('wrong credential identity fails before any access',async()=>{
 const f=fixture();f.env.FIREBASE_CLIENT_EMAIL='wrong';assert.equal((await f.route.POST(f.request())).status,503);assert.equal(f.ops(),0);
});
