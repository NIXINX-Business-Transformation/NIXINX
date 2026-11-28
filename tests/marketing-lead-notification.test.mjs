import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const native=createRequire(import.meta.url);
const source=file=>ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function harness(){
 const rows=new Map(),mail=[];let turnstileHostname='nixinx.com';let serial=0,sendStatus=200,failAudit=false,failBudget=false,tail=Promise.resolve();
 const env={LEADS_HASH_SECRET:'fixture',LEAD_NOTIFICATIONS_ENABLED:'false',RESEND_API_KEY:'fixture',RESEND_FROM_EMAIL:'NIXINX <notifications@nixinx.com>',LEAD_NOTIFY_EMAIL:'sales@nixinx.com',LEAD_NOTIFICATION_DAILY_LIMIT:'2'};
 const ref=key=>({key,id:key.split('/').at(-1),update:async value=>{if(failAudit)throw Error('audit unavailable');rows.set(key,{...rows.get(key),...value});}});
 const db={collection:name=>({doc:(id='fixture-lead-'+String(++serial).padStart(8,'0'))=>ref(name+'/'+id)}),runTransaction:fn=>{
  const next=tail.then(async()=>{const writes=[];const tx={get:async r=>{if(failBudget&&r.key.includes('notification-utc-day-'))throw Error('budget unavailable');return {exists:rows.has(r.key),data:()=>rows.get(r.key)};},set:(r,v)=>writes.push([r.key,{...rows.get(r.key),...v}]),create:(r,v)=>writes.push([r.key,v])};const result=await fn(tx);for(const [key,val] of writes)rows.set(key,val);return result;});tail=next.catch(()=>{});return next;}};
 const send=async(url,opts)=>{if(url==='https://challenges.cloudflare.com/turnstile/v0/siteverify')return new Response(JSON.stringify({success:opts.body.get('response')==='verified-token',hostname:turnstileHostname}));assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(opts.body);assert.ok([...rows.keys()].some(k=>k==='marketing_leads/'+opts.headers['Idempotency-Key'].split('/')[1]));mail.push({body,headers:opts.headers});if(sendStatus===0)throw Error('network');return new Response(JSON.stringify({id:'01a22349-ab84-7e5f-ba2d-176f4e75c4a3'}),{status:sendStatus});};
 const load=(file,mocks)=>{const module={exports:{}};new Function('require','module','exports','process','fetch',source(file))(id=>Object.hasOwn(mocks,id)?mocks[id]:native(id),module,module.exports,{env},send);return module.exports;};
 const helper=load('../lib/marketing-lead-notification.ts',{});
 const api=load('../app/api/leads/route.ts',{'next/server':{NextResponse:{json:(body,opts)=>({body,status:opts?.status??200})}},'firebase-admin/firestore':{FieldValue:{serverTimestamp:()=>0}},'@/lib/firebase-admin':{getLeadDb:()=>db},'@/lib/marketing-lead-notification':helper});
 const form={name:'Private Name',email:'private@example.test',company:'Private Company',message:'Private prospect message',intent:'software',locale:'es',consent:true};
 const post=(body=form,ip='192.0.2.10',origin='https://nixinx.com')=>api.POST({headers:new Headers({origin,host:'nixinx.com','x-real-ip':ip}),json:async()=>body});
 return {rows,mail,env,form,post,turnstileHostname:v=>{turnstileHostname=v;},leads:()=>[...rows.entries()].filter(([k])=>k.startsWith('marketing_leads/')).map(([,v])=>v),enable:()=>{env.LEAD_NOTIFICATIONS_ENABLED='true';},status:v=>{sendStatus=v;},failAudit:()=>{failAudit=true;},failBudget:()=>{failBudget=true;}};
}
test('public lead: disabled saves record without sending or reserving budget',async()=>{const h=harness();assert.equal((await h.post()).status,201);assert.equal(h.leads()[0].internalNotification.status,'NOT_CONFIGURED');assert.equal(h.mail.length,0);assert.equal([...h.rows.keys()].filter(k=>k.includes('notification-utc-day-')).length,0);});
test('public lead: fixed recipient, reference only and audit after persistence',async()=>{const h=harness();h.enable();assert.equal((await h.post({...h.form,to:'attacker@example.test'})).status,201);assert.equal(h.leads()[0].internalNotification.status,'ACCEPTED');assert.equal(h.mail.length,1);assert.deepEqual(h.mail[0].body.to,['sales@nixinx.com']);assert.ok(h.mail[0].headers['Idempotency-Key'].startsWith('nixinx-lead/'));for(const value of [h.form.name,h.form.email,h.form.company,h.form.message,'attacker@example.test'])assert.ok(!JSON.stringify(h.mail[0].body).includes(value));});
test('public lead: bad origin, consent and honeypot do not send',async()=>{const h=harness();h.enable();assert.equal((await h.post(h.form,'192.0.2.10','https://other.invalid')).status,403);assert.equal((await h.post({...h.form,consent:false})).status,400);assert.equal((await h.post({...h.form,website:'bot'})).status,200);assert.equal(h.leads().length,0);assert.equal(h.mail.length,0);});
test('public lead: shared daily budget is atomic and preserves leads after limit',async()=>{const h=harness();h.enable();const results=await Promise.all([h.post(h.form,'192.0.2.1'),h.post(h.form,'192.0.2.2'),h.post(h.form,'192.0.2.3')]);assert.deepEqual(results.map(x=>x.status),[201,201,201]);assert.equal(h.mail.length,2);assert.deepEqual(h.leads().map(x=>x.internalNotification.status).sort(),['ACCEPTED','ACCEPTED','RATE_LIMITED']);});
test('public lead: existing per-IP limit still applies',async()=>{const h=harness();h.enable();for(let i=0;i<5;i++)assert.equal((await h.post()).status,201);assert.equal((await h.post()).status,429);assert.equal(h.leads().length,5);assert.equal(h.mail.length,2);});
test('public lead: provider or budget failure preserves record',async()=>{for(const [status,expected] of [[403,'FAILED'],[500,'UNKNOWN'],[0,'UNKNOWN']]){const h=harness();h.enable();h.status(status);assert.equal((await h.post()).status,201);assert.equal(h.leads()[0].internalNotification.status,expected);}const h=harness();h.enable();h.failBudget();assert.equal((await h.post()).status,201);assert.equal(h.leads()[0].internalNotification.status,'UNKNOWN');assert.equal(h.mail.length,0);});
test('public lead: audit failure leaves pending, no second send; invalid config fails closed',async()=>{const h=harness();h.enable();h.failAudit();assert.equal((await h.post()).status,201);assert.equal(h.leads()[0].internalNotification.status,'PENDING');assert.equal(h.mail.length,1);const i=harness();i.enable();i.env.LEAD_NOTIFY_EMAIL='arbitrary@example.test';assert.equal((await i.post()).status,201);assert.equal(i.leads()[0].internalNotification.status,'FAILED');assert.equal(i.mail.length,0);const j=harness();j.enable();j.env.LEAD_NOTIFICATION_DAILY_LIMIT='0';assert.equal((await j.post()).status,201);assert.equal(j.mail.length,0);});

function enableAcknowledgement(h,limit='6'){
 h.enable();h.env.LEAD_ACKNOWLEDGEMENT_ENABLED='true';h.env.TURNSTILE_SECRET_KEY='fixture';h.env.LEAD_NOTIFICATION_DAILY_LIMIT=limit;
 return {...h.form,turnstileToken:'verified-token'};
}
test('MKT-05 sends only to persisted address, localized static copy and distinct audit',async()=>{
 for(const locale of ['en','es','fr']){
  const h=harness(),form=enableAcknowledgement(h);
  assert.equal((await h.post({...form,locale,to:'other@example.test'})).status,201);
  assert.equal(h.mail.length,2);
  assert.deepEqual(h.mail[1].body.to,[h.form.email]);
  assert.equal(h.mail[1].body.subject,({en:'NIXINX | Inquiry received',es:'NIXINX | Solicitud recibida',fr:'NIXINX | Demande reçue'})[locale]);
  assert.ok(h.mail[1].headers['Idempotency-Key'].startsWith('nixinx-lead-ack/'));
  assert.equal(h.leads()[0].prospectAcknowledgement.status,'ACCEPTED');
  assert.ok(!JSON.stringify(h.mail[1].body).includes(h.form.message));
 }
});
test('MKT-05 remains off without verified bot protection or explicit flag',async()=>{
 const h=harness();h.enable();h.env.LEAD_ACKNOWLEDGEMENT_ENABLED='true';
 assert.equal((await h.post()).status,201);assert.equal(h.mail.length,1);
 assert.equal(h.leads()[0].prospectAcknowledgement.status,'NOT_CONFIGURED');
 const i=harness();const form=enableAcknowledgement(i);i.env.LEAD_ACKNOWLEDGEMENT_ENABLED='false';
 assert.equal((await i.post(form)).status,201);assert.equal(i.mail.length,1);
 const j=harness(),bad=enableAcknowledgement(j);assert.equal((await j.post({...bad,turnstileToken:'invalid'})).status,403);assert.equal(j.mail.length,0);
});
test('MKT-05 shares existing daily budget, preserves leads and suppresses repeated recipient',async()=>{
 const h=harness(),form=enableAcknowledgement(h);
 assert.equal((await h.post(form,'192.0.2.1')).status,201);
 assert.equal((await h.post({...form,email:form.email.toUpperCase()},'192.0.2.2')).status,201);
 assert.equal(h.mail.length,3);
 assert.deepEqual(h.leads().map(x=>x.prospectAcknowledgement.status),['ACCEPTED','RATE_LIMITED']);
 const i=harness(),limited=enableAcknowledgement(i,'1');
 assert.equal((await i.post(limited)).status,201);assert.equal(i.mail.length,1);
 assert.equal(i.leads()[0].prospectAcknowledgement.status,'RATE_LIMITED');
});
test('MKT-05 never sends after failed internal transport and preserves submitted lead',async()=>{
 const h=harness(),form=enableAcknowledgement(h);h.status(500);
 assert.equal((await h.post(form)).status,201);assert.equal(h.mail.length,1);
 assert.equal(h.leads()[0].prospectAcknowledgement.status,'NOT_CONFIGURED');
});

test('MKT-05 requires canonical Turnstile hostname without disrupting existing lead capture',async()=>{
 for(const hostname of [undefined,'other.example.test','nixinx.com.other.example.test']){
  const h=harness(),form=enableAcknowledgement(h);h.turnstileHostname(hostname);
  assert.equal((await h.post(form)).status,201);assert.equal(h.mail.length,1);
  assert.equal(h.leads()[0].internalNotification.status,'ACCEPTED');
  assert.equal(h.leads()[0].prospectAcknowledgement.status,'NOT_CONFIGURED');
 }
});
