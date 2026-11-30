import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../app/api/internal/crm-commercial-wif-probe/route.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const host='nixinx-fixture-nixinx-projects.vercel.app';
function fixture(){
 const env={VERCEL:'1',VERCEL_ENV:'production',VERCEL_URL:host,CRM_RECEIVER_AUTH_ENABLED:'false',JIRA_INTEGRATION_ENABLED:'false',CRM_OPERATOR_REGISTRY_JSON:'private-fixture'};
 let calls=0,creds=0,fail=false,subject='123',disabled=false,duplicate=false;
 const deps={'../../../../lib/commercial-crm-wif':{createCommercialCrmCredential:options=>{creds++;assert.equal(options.enabled,true);assert.equal(options.env.CRM_RECEIVER_AUTH_ENABLED,'true');assert.equal(env.CRM_RECEIVER_AUTH_ENABLED,'false');return {async getAccessToken(){return {access_token:'synthetic.token',expires_in:60}}};}},'../../../../lib/crm-protocol/operator-policy.mjs':{decodePrivateOperatorRegistry:x=>{assert.equal(x,'private-fixture');return [{active:true,uid:'fixture',subject:'123'}];}}};
 const fetchMock=async(url,opts)=>{calls++;assert.equal(url,'https://identitytoolkit.googleapis.com/v1/projects/nixinx-crm/accounts:lookup');assert.deepEqual(JSON.parse(opts.body),{localId:['fixture']});assert.equal(opts.headers.Authorization,'Bearer synthetic.token');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');if(fail)return new Response('{}',{status:403});const user={localId:'fixture',disabled,emailVerified:true,providerUserInfo:[{providerId:'google.com',rawId:subject,federatedId:subject}]};return Response.json({users:duplicate?[user,user]:[user]});};
 const m={exports:{}};new Function('module','exports','require','process','Date','fetch',src)(m,m.exports,k=>{if(k.startsWith('firebase-admin'))throw Error('GLOBAL_APP_FORBIDDEN');return deps[k]??require(k);},{env},class extends Date{static now(){return Date.parse('2026-11-30T21:00:00Z')}},fetchMock);
 const request=(h=host,origin='https://'+h,method='POST',marker='run-once')=>new Request('https://'+h+'/api/internal/crm-commercial-wif-probe',{method,headers:{host:h,origin,'x-nx-crm-probe':marker}});
 return {route:m.exports,env,request,calls:()=>calls,creds:()=>creds,fail:()=>{fail=true},mismatch:()=>{subject='456'},disabled:()=>{disabled=true},duplicate:()=>{duplicate=true}};
}
test('GET is inert and custom domains, bad origin, marker, preview and active integration fail closed',async()=>{
 const f=fixture();assert.equal((await f.route.GET(f.request(host,'https://'+host,'GET'))).status,200);
 for(const req of [f.request('nixinx.com'),f.request(host,'https://other.invalid'),f.request(host,'https://'+host,'POST','wrong')])assert.equal((await f.route.POST(req)).status,404);
 f.env.VERCEL_ENV='preview';assert.equal((await f.route.POST(f.request())).status,404);
 f.env.VERCEL_ENV='production';f.env.JIRA_INTEGRATION_ENABLED='true';assert.equal((await f.route.POST(f.request())).status,404);
 f.env.JIRA_INTEGRATION_ENABLED='false';f.env.CRM_RECEIVER_AUTH_ENABLED='true';assert.equal((await f.route.POST(f.request())).status,404);
 assert.equal(f.calls(),0);assert.equal(f.creds(),0);
});
test('isolated lookup returns only fixed PASS, does not change flags',async()=>{
 const f=fixture(),res=await f.route.POST(f.request());assert.equal(res.status,200);assert.deepEqual(await res.json(),{status:'PASS',identity:'COMERCIAL_AUTH_ONLY_VERIFIED'});assert.equal(f.calls(),1);assert.equal(f.env.CRM_RECEIVER_AUTH_ENABLED,'false');assert.equal(f.env.JIRA_INTEGRATION_ENABLED,'false');
});
test('lookup error or subject mismatch returns fixed failure',async()=>{
 for(const change of ['fail','mismatch','disabled','duplicate']){const f=fixture();f[change]();const res=await f.route.POST(f.request());assert.equal(res.status,503);assert.deepEqual(await res.json(),{status:'NOT_VERIFIED'});}
});
