import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from '../scripts/jira-readonly-proof.mjs';
const env={VERCEL:'1',VERCEL_ENV:'production',JIRA_INTEGRATION_ENABLED:'false',JIRA_CLOUD_ID:'550cce4c-1445-4d1a-bcdf-91128478241a',JIRA_PROJECT_KEY:'DEV',JIRA_SERVICE_DESK_ID:'1',JIRA_REQUEST_TYPE_ID:'1',JIRA_CLIENT_ID:'fixture-id',JIRA_CLIENT_SECRET:'fixture-secret'};
const token={access_token:'fixture.token',token_type:'Bearer',expires_in:3600,scope:'read:jira-work write:issue:jira write:issue.property:jira read:request:jira-service-management write:request:jira-service-management read:user:jira'};
const json=v=>new Response(JSON.stringify(v));
const issue={key:'DEV-1',id:'10002',fields:{project:{key:'DEV',id:'10000'},status:{id:'10000'},issuetype:{id:'10001'},customfield_10010:{requestType:{id:'1',serviceDeskId:'1',issueTypeId:'10001'}}}};
test('build proof does nothing outside Vercel production or if flag/config is unsafe',async()=>{
 for(const e of [{...env,VERCEL_ENV:'preview'},{...env,VERCEL:undefined},{...env,JIRA_INTEGRATION_ENABLED:'true'},{...env,JIRA_CLIENT_SECRET:''},{...env,JIRA_PROJECT_KEY:'OTHER'}]){
  let called=false;const r=await probe(e,async()=>{called=true;throw Error('never')});assert.equal(called,false);assert.notEqual(r.status,'PASS');
 }
});
test('proof performs OAuth and exactly three fixed read calls, never any Jira mutation',async()=>{
 const calls=[];const result=await probe(env,async(url,opt)=>{
  calls.push([url,opt.method]);assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  if(calls.length===1){assert.equal(url,'https://auth.atlassian.com/oauth/token');assert.equal(opt.body.get('client_secret'),'fixture-secret');return json(token);}
  assert.equal(opt.headers.Authorization,'Bearer fixture.token');assert.equal(opt.method,'GET');
  if(calls.length===2)return json(issue);
  if(calls.length===3)return json({transitions:[{id:'61'}]});
  return json({issueKey:'DEV-1',issueId:'10002'});
 });
 assert.deepEqual(result,{stage:'COMPLETE',status:'PASS'});assert.equal(calls.length,4);
 assert.deepEqual(calls.slice(1).map(x=>x[0].split('/ex/jira/')[1].split('/').slice(1).join('/')),['rest/api/3/issue/DEV-1?fields=status,project,issuetype,customfield_10010','rest/api/3/issue/DEV-1/transitions?expand=transitions.fields','rest/servicedeskapi/request/DEV-1']);
});
test('legacy, delete scope, invalid token, HTTP errors and secret-bearing errors fail without leaking payload',async()=>{
 for(const scope of [token.scope+' delete:issue:jira',token.scope+' write:jira-work','read:jira-work']){
  let calls=0;assert.deepEqual(await probe(env,async()=>{calls++;return json({...token,scope});}),{stage:'SCOPES',status:'MISMATCH'});assert.equal(calls,1);
 }
 assert.deepEqual(await probe(env,async()=>new Response('fixture-secret',{status:401})),{stage:'OAUTH',status:'HTTP_401'});
 assert.deepEqual(await probe(env,async()=>{throw Error('fixture-secret');}),{stage:'OAUTH',status:'FAILED'});
 let n=0;assert.deepEqual(await probe(env,async()=>++n===1?json(token):json({key:'OTHER-1'})),{stage:'DEV1',status:'INVALID_RESPONSE'});assert.equal(n,2);
});

test('JSM omissions require independently verified Jira request type; conflicting metadata never passes',async()=>{
 const run=async(i,j)=>{let n=0;return probe(env,async()=>json([token,i,{transitions:[{id:'61'}]},j][n++]));};
 const j={issueKey:'DEV-1',issueId:'10002'};
 assert.deepEqual(await run(issue,j),{stage:'COMPLETE',status:'PASS'});
 assert.deepEqual(await run(issue,{...j,requestTypeId:'2'}),{stage:'JSM_READ',status:'TYPE_MISMATCH'});
 assert.deepEqual(await run(issue,{...j,serviceDeskId:'2'}),{stage:'JSM_READ',status:'DESK_MISMATCH'});
 assert.deepEqual(await run(issue,{...j,issueId:'10003'}),{stage:'JSM_READ',status:'ISSUE_ID_MISMATCH'});
 assert.deepEqual(await run({...issue,fields:{...issue.fields,customfield_10010:null}},j),{stage:'REQUEST_TYPE',status:'MISMATCH'});
});
