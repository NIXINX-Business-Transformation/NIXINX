import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const source=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-crm-wif.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function fixture(){
 const calls=[], data={oidc:'synthetic.oidc.token',access:'synthetic.access.token',expiry:Date.now()+120000,fail:false};
 const deps={'server-only':{},'@vercel/oidc':{getVercelOidcToken:async()=>{calls.push('oidc');return data.oidc;}},'google-auth-library':{ExternalAccountClient:{fromJSON(o){
  calls.push(o);return {get credentials(){return {expiry_date:data.expiry};},async getAccessToken(){await o.subject_token_supplier.getSubjectToken();if(data.fail)throw Error('private synthetic detail');return {token:data.access};}};
 }}}};
 const m={exports:{}};new Function('module','exports','require',source)(m,m.exports,k=>deps[k]??require(k));
 const env={VERCEL:'1',VERCEL_ENV:'production',CRM_RECEIVER_AUTH_ENABLED:'true'};
 return {create:m.exports.createCommercialCrmCredential,calls,data,env};
}
test('explicit gate rejects all unapproved runtime contexts before SDK configuration',()=>{
 for(const change of [{enabled:false},{env:{}},{env:{VERCEL:'1',VERCEL_ENV:'preview',CRM_RECEIVER_AUTH_ENABLED:'true'}},{env:{VERCEL:'1',VERCEL_ENV:'production',CRM_RECEIVER_AUTH_ENABLED:'false'}},{env:{VERCEL:'1',VERCEL_ENV:'production',CRM_RECEIVER_AUTH_ENABLED:'true',FIREBASE_AUTH_EMULATOR_HOST:''}}]){
  const f=fixture();assert.throws(()=>f.create({enabled:true,env:f.env,...change}),/CRM_RECEIVER_AUTH_DISABLED/);assert.equal(f.calls.length,0);
 }
});
test('fixed independent provider and service account; token fetched lazily',async()=>{
 const f=fixture(), credential=f.create({enabled:true,env:{...f.env,FIREBASE_PROJECT_ID:'other',FIREBASE_PRIVATE_KEY:'synthetic-unused'}});
 assert.equal(f.calls.length,1);
 const o=f.calls[0];assert.equal(o.audience,'//iam.googleapis.com/projects/850582479083/locations/global/workloadIdentityPools/nixinx-commercial-crm-prod/providers/vercel-commercial-prod');
 assert.equal(o.service_account_impersonation_url,'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/nixinx-commercial-crm-auth@nixinx-crm.iam.gserviceaccount.com:generateAccessToken');
 assert.equal(o.token_url,'https://sts.googleapis.com/v1/token');assert.deepEqual(o.scopes,['https://www.googleapis.com/auth/cloud-platform']);
 assert.equal(o.credential_source,undefined);
 const token=await credential.getAccessToken();assert.equal(token.access_token,'synthetic.access.token');assert.ok(token.expires_in>0&&token.expires_in<=120);assert.equal(f.calls[1],'oidc');
});
test('malformed tokens, stale expiry and SDK failures are denied with generic errors',async()=>{
 for(const change of [{oidc:''},{oidc:'bad token'},{access:null},{access:'x'.repeat(16385)},{expiry:Date.now()-1000},{expiry:NaN},{fail:true}]){
  const f=fixture();Object.assign(f.data,change);const c=f.create({enabled:true,env:f.env});
  await assert.rejects(()=>c.getAccessToken(),{message:'CRM_RECEIVER_WIF_UNAVAILABLE'});
 }
});
