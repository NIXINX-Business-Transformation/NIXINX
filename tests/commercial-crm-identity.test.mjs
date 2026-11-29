import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const src=ts.transpileModule(fs.readFileSync(new URL('../lib/commercial-crm-identity.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const audience='https://nixinx.com/api/internal/crm/queue#sha256='+'a'.repeat(64);
function fixture(){
 const apps=[],calls=[];
 const data={payload:{iss:'https://accounts.google.com',sub:'111101632702108899366',aud:audience,iat:1000,exp:4600,email:'private'},decoded:{aud:'nixinx-crm',iss:'https://securetoken.google.com/nixinx-crm',uid:'operator-fixture',sub:'operator-fixture',email_verified:true,firebase:{sign_in_provider:'google.com',identities:{'google.com':['1234']}}},user:{uid:'operator-fixture',disabled:false,emailVerified:true,providerData:[{providerId:'google.com',uid:'1234'}]}};
 const deps={'server-only':{},'google-auth-library':{OAuth2Client:class{async verifyIdToken(o){calls.push(['google',o]);if(data.payload instanceof Error)throw data.payload;return {getPayload:()=>data.payload};}}},'firebase-admin/app':{getApps:()=>apps,initializeApp:(options,name)=>{const app={options,name};apps.push(app);return app;}},'firebase-admin/auth':{getAuth:app=>({verifyIdToken:async(proof,revoked)=>{calls.push(['firebase',app.options.projectId,revoked]);if(data.decoded instanceof Error)throw data.decoded;return data.decoded;},getUser:async uid=>{calls.push(['user',uid]);return data.user;}})}};
 const m={exports:{}};new Function('module','exports','require',src)(m,m.exports,k=>deps[k]??require(k));
 const opts={enabled:true,credential:{getAccessToken:async()=>({access_token:'fixture',expires_in:60})},env:{VERCEL:'1',VERCEL_ENV:'production',CRM_RECEIVER_AUTH_ENABLED:'true'}};
 return {create:m.exports.createCommercialCrmVerifiers,opts,apps,calls,data};
}
test('production plus explicit flag and credential, no default app or network on creation',()=>{
 const f=fixture();for(const change of [{enabled:false},{credential:null},{env:{...f.opts.env,VERCEL_ENV:'preview'}},{env:{...f.opts.env,FIREBASE_AUTH_EMULATOR_HOST:'localhost'}}])assert.throws(()=>f.create({...f.opts,...change}));
 f.create(f.opts);assert.equal(f.apps.length,0);assert.equal(f.calls.length,0);
});
test('Google SDK verifies exact request audience and returns minimal claims',async()=>{
 const f=fixture(),s=f.create(f.opts);assert.equal(await s.verifyWorkloadProof({token:'fixture.token',audience:'https://other.example'}),null);assert.equal(f.calls.length,0);
 const r=await s.verifyWorkloadProof({token:'fixture.token',audience});assert.deepEqual(f.calls[0],['google',{idToken:'fixture.token',audience}]);assert.equal(r.sub,'111101632702108899366');assert.equal(r.email,undefined);
 f.data.payload={...f.data.payload,aud:'other'};assert.equal(await s.verifyWorkloadProof({token:'fixture.token',audience}),null);
 f.data.payload=new Error('private');assert.equal(await s.verifyWorkloadProof({token:'fixture.token',audience}),null);
});
test('independent Firebase revocation and live Google subject verification, named app only',async()=>{
 const f=fixture(),s=f.create(f.opts);
 assert.deepEqual(await s.verifyOperatorProof('fixture.token'),{projectId:'nixinx-crm',uid:'operator-fixture',issuer:'https://accounts.google.com',subject:'1234'});
 assert.deepEqual(f.calls,[['firebase','nixinx-crm',true],['user','operator-fixture']]);assert.equal(f.apps[0].name,'nixinx-comercial-crm-verifier');assert.equal(f.apps[0].options.credential,f.opts.credential);
 assert.equal(await f.create(f.opts).verifyOperatorProof('fixture.token'),null);
});
test('foreign project, revocation, disabled, provider mismatch and unverified email denied',async()=>{
 for(const variant of ['foreign','revoked','disabled','provider','email','link','tenant']){
  const f=fixture(),s=f.create(f.opts);
  if(variant==='foreign')f.data.decoded.aud='nixinx-bt';
  if(variant==='revoked')f.data.decoded=new Error('auth/id-token-revoked');
  if(variant==='disabled')f.data.user.disabled=true;
  if(variant==='provider')f.data.decoded.firebase.sign_in_provider='password';
  if(variant==='tenant')f.data.decoded.firebase.tenant='foreign-tenant';
  if(variant==='email')f.data.user.emailVerified=false;
  if(variant==='link')f.data.user.providerData[0].uid='9999';
  assert.equal(await s.verifyOperatorProof('fixture.token'),null);
 }
});
