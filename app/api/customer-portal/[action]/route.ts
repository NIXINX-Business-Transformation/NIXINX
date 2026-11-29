import { NextRequest, NextResponse } from 'next/server';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { commercialCatalog, reconcileStripe } from '@/lib/commercial-stripe-catalog';
import { billingCustomer, hostedBilling, billingSubscriptions } from '@/lib/customer-billing';
import { recordBillingEvent } from '@/lib/commercial-billing-events';
import {validateCommercialProfile,profileLimits,normalizeCanadianPostal,legalBillingName} from '@/lib/commercial-profile-validation';
import {reservedApplicationIds,resumableCommercialOrder,openCheckoutUrl,isConfirmedCommercialPayment,cancellationApplicationIds} from '@/lib/commercial-app-eligibility';
import {countryCode,provinceCode} from '@/lib/commercial-geography';
import { commercialTaxPolicy, quoteTax } from '@/lib/commercial-tax';
import {confirmedDeclaredTaxAddress,sameDeclaredTaxAddress,changedFiscalProfileFields,confirmedFiscalProfileChange,profileRevisionMatches,paidFiscalReviewRequired,sameHeldPayment,fiscalProfileAddress,knownStripeAddressConflicts} from '@/lib/commercial-billing-address';
import {invoiceAdjustments} from '@/lib/commercial-invoice-adjustments';
import { CONSENT_VERSION } from '@/lib/commercial-consents';
import {notifySupportRequest} from '@/lib/commercial-support-notification';
import {validNewOrganizationAcronym,normalizeOrganizationAcronym} from '@/lib/organization-acronym';
import {buildApplicationPriceBindings} from '@/lib/commercial-contracted-items';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const cookie='__Host-nx-commercial', ttl=86400000;
const result=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail=(code:string,status=400)=>result({error:code},status);
const str=(v:unknown)=>typeof v==='string'?v.trim():'';
const slug=/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])$/;
// Bind the optimistic concurrency token to the authenticated account and the full document revision.
function profileRevision(uid:string,snapshot:FirebaseFirestore.DocumentSnapshot){const time=snapshot.updateTime;if(snapshot.exists&&!time)throw Error('PROFILE_REVISION_REQUIRED');return createHash('sha256').update(JSON.stringify([uid,time?`${time.seconds}:${time.nanoseconds}`:'missing'])).digest('hex');}
function service(){
 const projectId=process.env.FIREBASE_PROJECT_ID,clientEmail=process.env.FIREBASE_CLIENT_EMAIL,privateKey=process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g,'\n');
 if(!projectId||!clientEmail||!privateKey)throw Error('NOT_CONFIGURED');
 const app=getApps().find(a=>a.name==='commercial')??initializeApp({credential:cert({projectId,clientEmail,privateKey}),projectId},'commercial');
 return {auth:getAuth(app),db:getFirestore(app)};
}
function origin(){const u=new URL(process.env.CUSTOMER_PORTAL_ORIGIN||'');if(u.protocol!=='https:')throw Error('NOT_CONFIGURED');return u.origin;}
async function user(req:NextRequest){try{const t=req.cookies.get(cookie)?.value;if(!t)return null;const u=await service().auth.verifySessionCookie(t,true);return u.email_verified&&u.email?u:null;}catch{return null;}}
async function firebase(action:string,body:object){
 const key=process.env.CUSTOMER_FIREBASE_WEB_API_KEY;if(!key)throw Error('NOT_CONFIGURED');
 const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+action+'?key='+encodeURIComponent(key),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('AUTH_FAILED');return res.json();
}
async function stripe(path:string,form?:URLSearchParams,idempotency?:string,onHttpError?:(status:number)=>void){
 const key=process.env.STRIPE_COMMERCIAL_SECRET_KEY;if(!key?.startsWith('rk_test_'))throw Error('SANDBOX_NOT_CONFIGURED');
 const headers:Record<string,string>={Authorization:'Bearer '+key,'Stripe-Version':'2024-06-20'};
 if(form)headers['Content-Type']='application/x-www-form-urlencoded';if(idempotency)headers['Idempotency-Key']=idempotency;
 const res=await fetch('https://api.stripe.com/v1/'+path,{method:form?'POST':'GET',headers,body:form,cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!res.ok){onHttpError?.(res.status);throw Error('STRIPE_UNAVAILABLE');}const obj=await res.json();
 // Refund objects in the pinned API omit livemode. Only allow an exact
 // GET refund object on the sandbox key; invoiceAdjustments checks its PI.
 if(!form&&onHttpError&&/^refunds\/re_[A-Za-z0-9_]+$/.test(path)&&obj.object==='refund'&&obj.id===path.slice('refunds/'.length)){if(obj.livemode!==undefined&&obj.livemode!==false)throw Error('LIVE_REJECTED');return obj;}
 if(obj.object==='list'?(!Array.isArray(obj.data)||obj.data.some((v:{livemode?:boolean})=>v.livemode!==false)):obj.livemode!==false)throw Error('LIVE_REJECTED');return obj;
}
const catalog=commercialCatalog;
function signature(raw:string,header:string){
 const secret=process.env.STRIPE_SANDBOX_WEBHOOK_SECRET;if(!secret?.startsWith('whsec_'))return false;
 const pairs=header.split(',').map(p=>p.split('='));const t=pairs.find(p=>p[0]==='t')?.[1];
 if(!t||!/^\d+$/.test(t)||Math.abs(Date.now()/1000-Number(t))>300)return false;
 const hash=createHmac('sha256',secret).update(t+'.'+raw).digest();
 return pairs.some(p=>p[0]==='v1'&&/^[a-f0-9]{64}$/.test(p[1]||'')&&timingSafeEqual(hash,Buffer.from(p[1],'hex')));
}
async function verifyKnownCheckoutAddress(db:FirebaseFirestore.Firestore,uid:string,customer:string,policy:unknown,line2:unknown){
 const binding=await db.collection('commercial_billing_customers').doc(uid).get();
 if(binding.get('uid')!==uid||binding.get('environment')!=='sandbox'||binding.get('stripeCustomerId')!==customer||!/^cus_[A-Za-z0-9]+$/.test(customer))throw Error('BILLING_BINDING_INVALID');
 const c=await stripe('customers/'+encodeURIComponent(customer));
 if(c.deleted||c.id!==customer||c.metadata?.nixinx_owner!=='nixinx-commercial-sandbox-v1'||c.metadata?.nixinx_uid_hash!==createHash('sha256').update(uid).digest('hex'))throw Error('BILLING_BINDING_INVALID');
 if(knownStripeAddressConflicts(policy,line2,c.address))throw Error('BILLING_ADDRESS_REVIEW_REQUIRED');
}
async function webhook(req:NextRequest){
 const raw=await req.text();if(raw.length>1000000||!signature(raw,req.headers.get('stripe-signature')||''))return fail('INVALID_SIGNATURE');
 const event=JSON.parse(raw);if(event.livemode!==false)return fail('LIVE_REJECTED');
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)){
  await recordBillingEvent(service().db,event,stripe);
  return result({received:true});
 }
 const id=str(event.data?.object?.id);if(!/^cs_test_[A-Za-z0-9_]+$/.test(id))return fail('INVALID_SESSION');
 const s=await stripe('checkout/sessions/'+encodeURIComponent(id));
 if(s.payment_status!=='paid')return result({received:true});
 const orderId=str(s.client_reference_id);
 if(!/^[a-f0-9]{64}$/.test(orderId)||!['payment','subscription'].includes(s.mode)||s.status!=='complete'||!Number.isSafeInteger(s.amount_total)||s.amount_total<50||s.currency!=='cad'||(s.mode==='payment'&&typeof s.payment_intent!=='string')||(s.mode==='subscription'&&typeof s.subscription!=='string'))return fail('PAYMENT_MISMATCH',409);
 const {db}=service(),ref=db.collection('commercial_orders').doc(orderId),out=db.collection('commercial_provisioning_outbox').doc(orderId);
 const [existingOrder,existingOut]=await Promise.all([ref.get(),out.get()]);
 if(existingOut.exists){
  if(existingOrder.get('stripeSessionId')!==id||existingOut.get('payment.checkoutSessionId')!==id||s.metadata?.orderId!==orderId)return fail('ORDER_MISMATCH',409);
  return result({received:true});
 }
 let subscriptionId:string|null=null,paymentIntentId=s.payment_intent,invoiceAddress:unknown=null,initialInvoiceId:string|null=null;
 if(s.mode==='subscription'){
  const sub=await stripe('subscriptions/'+encodeURIComponent(s.subscription));
  if(sub.customer!==s.customer||sub.metadata?.orderId!==orderId||sub.id!==s.subscription||!/^sub_[A-Za-z0-9_]+$/.test(sub.id))return fail('PAYMENT_MISMATCH',409);
  const invoices=await stripe('invoices?'+new URLSearchParams({subscription:sub.id,limit:'100'}));
  const initial=invoices.data.filter((v:any)=>v.billing_reason==='subscription_create');
  if(invoices.has_more||initial.length!==1)return fail('PAYMENT_MISMATCH',409);
  const invoice=initial[0];
  if(invoice.status!=='paid'||invoice.billing_reason!=='subscription_create'||invoice.customer!==s.customer||invoice.subscription!==sub.id||invoice.amount_paid!==s.amount_total||invoice.currency!=='cad'||typeof invoice.id!=='string'||!/^in_[A-Za-z0-9_]+$/.test(invoice.id)||typeof invoice.payment_intent!=='string'||!/^pi_[A-Za-z0-9_]+$/.test(invoice.payment_intent))return fail('PAYMENT_MISMATCH',409);
  subscriptionId=sub.id;paymentIntentId=invoice.payment_intent;invoiceAddress=invoice.customer_address;initialInvoiceId=invoice.id;
 }
 await db.runTransaction(async tx=>{
  const [old,prior]=await Promise.all([tx.get(ref),tx.get(out)]);const order=old.data();
  if(!order||order.stripeSessionId!==id||(order.billingMode??'payment')!==s.mode||s.metadata?.orderId!==orderId||(order.stripeCustomerId&&order.stripeCustomerId!==s.customer)||(s.mode==='payment'?order.amount!==s.amount_total:(order.subtotal!==s.amount_subtotal||s.automatic_tax?.enabled!==true||s.automatic_tax?.status!=='complete'||!Number.isSafeInteger(s.total_details?.amount_tax)||s.total_details.amount_tax<0||s.amount_total!==order.subtotal+s.total_details.amount_tax))||order.currency!=='cad')throw Error('ORDER_MISMATCH');
  if(prior.exists){if(prior.get('payment.checkoutSessionId')!==id)throw Error('ORDER_MISMATCH');return;}
  if(order.status==='paid_review_test'){
   if(!sameHeldPayment(order,{sessionId:id,paymentIntentId,subscriptionId,amount:s.amount_total}))throw Error('ORDER_MISMATCH');
   return; // Never release a held payment via webhook replay.
  }
  if(order.status!=='pending_test')throw Error('ORDER_MISMATCH');
  if(subscriptionId&&paidFiscalReviewRequired(order.taxPolicy,order.declaredFiscalLine2,s.customer_details?.address,invoiceAddress)){
   tx.update(ref,{status:'paid_review_test',stripeSubscriptionId:subscriptionId,stripePaymentIntentId:paymentIntentId,stripeInvoiceId:initialInvoiceId,amount:s.amount_total,taxAmount:s.total_details.amount_tax,paidAt:FieldValue.serverTimestamp(),fiscalReview:{status:'PENDING',reason:'BILLING_ADDRESS_MISMATCH_OR_UNVERIFIED',eventId:event.id,createdAt:FieldValue.serverTimestamp()}});
   return;
  }
  tx.update(ref,{status:'paid_test',...(subscriptionId?{stripeSubscriptionId:subscriptionId,stripePaymentIntentId:paymentIntentId,stripeInvoiceId:initialInvoiceId,amount:s.amount_total,taxAmount:s.total_details.amount_tax}:{}),paidAt:FieldValue.serverTimestamp()});
  tx.create(out,{schemaVersion:1,requestId:orderId,environment:'sandbox',status:'PENDING_PROVISIONER',customer:order.profile,applicationIds:order.applicationIds,payment:{provider:'stripe',status:'paid',livemode:false,checkoutSessionId:id,paymentIntentId,eventId:event.id,amount:s.amount_total,currency:'cad'},createdAt:FieldValue.serverTimestamp()});
 });
 return result({received:true});
}
type Ctx={params:Promise<{action:string}>};
export async function GET(req:NextRequest,{params}:Ctx){
 try{const action=(await params).action;if(action==='auth-config'){const key=process.env.CUSTOMER_FIREBASE_WEB_API_KEY,projectId=process.env.FIREBASE_PROJECT_ID;if(!key||projectId!=='nixinx-bt')return fail('NOT_CONFIGURED',503);return result({apiKey:key,projectId,authDomain:projectId+'.firebaseapp.com'});}if(action!=='account')return fail('NOT_FOUND',404);const u=await user(req);if(!u)return fail('LOGIN_REQUIRED',401);
 const {db}=service();const [p,orders,items,tickets]=await Promise.all([db.collection('commercial_profiles').doc(u.uid).get(),db.collection('commercial_orders').where('uid','==',u.uid).limit(501).get(),catalog().catch(()=>null),db.collection('commercial_support_requests').where('uid','==',u.uid).limit(100).get()]);
 if(orders.size>500)return fail('ORDER_HISTORY_LIMIT',409);
 const records=orders.docs.map(d=>({id:d.id,status:d.get('status'),billingMode:d.get('billingMode')??'payment',subscriptionId:d.get('stripeSubscriptionId')??null,applicationIds:d.get('applicationIds')??[],amount:d.get('amount')??d.get('subtotal')??0,currency:d.get('currency'),date:d.get('paidAt')?.toMillis?.()??d.get('createdAt')?.toMillis?.()??null}));
 return result({email:u.email,profileRevision:profileRevision(u.uid,p),communication:{email:p.get('communication.email')===true,sms:p.get('communication.sms')===true},profile:p.data()??null,taxPolicy:commercialTaxPolicy(p.data()??null),items:(items??[]).map(({priceId,...item})=>item),catalogAvailable:items!==null,orders:records.sort((a,b)=>(b.date??0)-(a.date??0)),tickets:tickets.docs.map(d=>({id:d.id,kind:d.get('kind'),subject:d.get('subject'),status:d.get('status'),date:d.get('createdAt')?.toMillis?.()??null}))});
 }catch{return fail('PORTAL_UNAVAILABLE',503);}
}
const syncOrigin='https://controlde.nixinx.org';
const cors={'Access-Control-Allow-Origin':syncOrigin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store','Vary':'Origin'};
export async function OPTIONS(req:NextRequest,{params}:Ctx){
 if((await params).action!=='catalog-sync'||req.headers.get('origin')!==syncOrigin)return new Response(null,{status:403});
 return new Response(null,{status:204,headers:cors});
}
async function sync(req:NextRequest){
 if(req.headers.get('origin')!==syncOrigin)return fail('INVALID_ORIGIN',403);
 const auth=req.headers.get('authorization')||'';
 if(!auth.startsWith('Bearer ')||auth.length>8192)return NextResponse.json({error:'STAFF_REQUIRED'},{status:401,headers:cors});
 try{
  const data=await reconcileStripe(auth.slice(7));
  return NextResponse.json(data,{headers:cors});
 }catch(e){
  const code=e instanceof Error?e.message:'SYNC_FAILED';
  const safe=['STAFF_REQUIRED','CATALOG_UNAVAILABLE','CATALOG_LIMIT','CATALOG_INVALID','STRIPE_CATALOG_UNAVAILABLE','SANDBOX_NOT_CONFIGURED','LIVE_REJECTED','STRIPE_PRODUCT_CONFLICT','STRIPE_READBACK_FAILED','CATALOG_CHANGED_RETRY','STRIPE_CATALOG_LIMIT'];
  return NextResponse.json({error:safe.includes(code)?code:'SYNC_FAILED'},{status:code==='STAFF_REQUIRED'?403:503,headers:cors});
 }
}
// Staff lookup is read-only and uses Control's existing verified financial authority.
async function financialLookup(req:NextRequest){
 const authorization=req.headers.get('authorization')||'';
 if(!authorization.startsWith('Bearer ')||authorization.length>8192)return fail('STAFF_REQUIRED',401);
 const gate=await fetch(syncOrigin+'/api/commercial/financial-authority',{method:'POST',headers:{Authorization:authorization},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!gate.ok)return fail('STAFF_REQUIRED',gate.status===401?401:403);
 if((await gate.json()).authorized!==true)return fail('STAFF_REQUIRED',403);
 const raw=await req.text();if(raw.length>2000)return fail('REQUEST_TOO_LARGE',413);
 const b=JSON.parse(raw);
 // Read-only directory from the canonical acronym claims and their owning profiles.
 // Never use Control tenant records as substitutes for commercial identities.
 if(b.directory===true){
  if(Object.keys(b).some(k=>!['directory','cursor'].includes(k))||(b.cursor!==undefined&&(typeof b.cursor!=='string'||!slug.test(b.cursor))))return fail('INVALID_DIRECTORY_REQUEST');
  const {db}=service();
  let query=db.collection('commercial_acronyms').orderBy('__name__');
  if(b.cursor)query=query.startAfter(b.cursor);
  const page=await query.limit(101).get(),claims=page.docs.slice(0,100);
  const identities=claims.map(d=>({acronym:d.id,uid:d.get('uid')}));
  if(identities.some(x=>!slug.test(x.acronym)||typeof x.uid!=='string'||!x.uid||x.uid.includes('/')))return fail('BILLING_RECONCILIATION_REQUIRED',409);
  const profiles=identities.length?await db.getAll(...identities.map(x=>db.collection('commercial_profiles').doc(x.uid))):[];
  if(profiles.some((p,i)=>!p.exists||p.get('acronym')!==identities[i].acronym||typeof p.get('company')!=='string'||!p.get('company').trim()))return fail('BILLING_RECONCILIATION_REQUIRED',409);
  return result({customers:identities.map((x,i)=>({acronym:x.acronym,company:profiles[i].get('company')})),cursor:page.size>100?claims[claims.length-1].id:null});
 }
 const acronym=str(b.acronym);
 if(!slug.test(acronym))return fail('INVALID_ACRONYM');
 const {db}=service(),claim=await db.collection('commercial_acronyms').doc(acronym).get();
 const uid=claim.get('uid');if(typeof uid!=='string'||!uid)return result({payments:[]});
 const [profile,binding,orders]=await Promise.all([db.collection('commercial_profiles').doc(uid).get(),db.collection('commercial_billing_customers').doc(uid).get(),db.collection('commercial_orders').where('uid','==',uid).limit(501).get()]);
 if(profile.get('acronym')!==acronym||orders.size>500)return fail('BILLING_RECONCILIATION_REQUIRED',409);
 const customer=binding.get('stripeCustomerId');if(!customer)return result({payments:[]});
 if(binding.get('uid')!==uid||binding.get('environment')!=='sandbox'||!/^cus_[A-Za-z0-9]+$/.test(customer))return fail('BILLING_BINDING_INVALID',409);
 const c=await stripe('customers/'+customer);
 if(c.deleted||c.metadata?.nixinx_owner!=='nixinx-commercial-sandbox-v1'||c.metadata?.nixinx_uid_hash!==createHash('sha256').update(uid).digest('hex'))return fail('BILLING_BINDING_INVALID',409);
 const page=await stripe('invoices?'+new URLSearchParams({customer,limit:'100'}));
 if(page.has_more)return fail('BILLING_HISTORY_LIMIT',409);
 const payments=page.data.flatMap((invoice:any)=>{
  if(invoice.customer!==customer||invoice.status!=='paid'||invoice.currency!=='cad'||typeof invoice.payment_intent!=='string'||!/^pi_[A-Za-z0-9]+$/.test(invoice.payment_intent))return [];
  const matches=orders.docs.filter(d=>isConfirmedCommercialPayment(d.get('status'))&&d.get('stripeSubscriptionId')===invoice.subscription);
  if(matches.length!==1)return [];
  const applicationIds=matches[0].get('applicationIds');
  if(!Array.isArray(applicationIds)||!applicationIds.length)return [];
  if(!/^in_[A-Za-z0-9]+$/.test(invoice.id??'')||!Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<=0)return [];
  return [{paymentIntentId:invoice.payment_intent,invoiceId:invoice.id,orderId:matches[0].id,customerId:customer,subscriptionId:invoice.subscription,invoiceNumber:invoice.number??null,applicationIds,amount:invoice.amount_paid,currency:'cad',date:invoice.created*1000}];
 });
 return result({acronym,company:profile.get('company')??null,payments});
}
export async function POST(req:NextRequest,{params}:Ctx){
 try{
 const {action}=await params;if(action==='stripe-webhook')return await webhook(req);if(action==='catalog-sync')return await sync(req);if(action==='financial-lookup')return await financialLookup(req);
 if(req.headers.get('origin')!==origin()||req.nextUrl.origin!==origin())return fail('INVALID_ORIGIN',403);
 const raw=await req.text();if(raw.length>(action==='profile'?150000:10000))return fail('REQUEST_TOO_LARGE',413);const body=JSON.parse(raw||'{}');
 if(action==='google-login'){
  const idToken=typeof body.idToken==='string'?body.idToken:'';
  if(!idToken||idToken.length>8192)return fail('AUTH_FAILED',401);
  const {auth}=service();
  const decoded=await auth.verifyIdToken(idToken,true).catch(()=>null);
  if(!decoded?.email_verified||!decoded.email||decoded.firebase.sign_in_provider!=='google.com'||Math.abs(Date.now()/1000-decoded.auth_time)>300)return fail('AUTH_FAILED',401);
  const session=await auth.createSessionCookie(idToken,{expiresIn:ttl});
  const response=result({ok:true});response.cookies.set(cookie,session,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:ttl/1000});return response;
 }
 if(action==='register'||action==='login'||action==='reset'){
  const email=str(body.email).toLowerCase(),password=typeof body.password==='string'?body.password:'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return fail('INVALID_EMAIL');
  if(action==='reset'){try{await firebase('sendOobCode',{requestType:'PASSWORD_RESET',email});}catch{}return result({ok:true});}
  if(password.length<8||password.length>128)return fail('INVALID_PASSWORD');
  const token=await firebase(action==='register'?'signUp':'signInWithPassword',{email,password,returnSecureToken:true});
  const {auth}=service(),decoded=await auth.verifyIdToken(token.idToken,true);
  if(!decoded.email_verified){await firebase('sendOobCode',{requestType:'VERIFY_EMAIL',idToken:token.idToken});return result({verifyEmail:true});}
  const session=await auth.createSessionCookie(token.idToken,{expiresIn:ttl});const r=result({ok:true});r.cookies.set(cookie,session,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:ttl/1000});return r;
 }
 if(action==='logout'){const r=result({ok:true});r.cookies.set(cookie,'',{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:0});return r;}
 const u=await user(req);if(!u)return fail('LOGIN_REQUIRED',401);
 const {db}=service(),p=db.collection('commercial_profiles').doc(u.uid);
 if(action==='acronym-availability'){
  const candidate=typeof body.acronym==='string'?normalizeOrganizationAcronym(body.acronym):'';
  if(!validNewOrganizationAcronym(candidate))return fail('INVALID_NEW_ACRONYM',400);
  const status=await db.runTransaction(async tx=>{
   const [profile,claim]=await Promise.all([tx.get(p),tx.get(db.collection('commercial_acronyms').doc(candidate))]);
   if(profile.exists)return 'immutable';
   return claim.exists?'taken':'available';
  },{readOnly:true});
  return result({acronym:candidate,status});
 }
 if(action==='communication-preferences'){
  if(typeof body.email!=='boolean'||typeof body.sms!=='boolean'||body.version!==CONSENT_VERSION||!['en','es','fr'].includes(body.locale))return fail('INVALID_CONSENT');
  const ref=p.collection('communication_history').doc();
  await db.runTransaction(async tx=>{
   const old=await tx.get(p);if(!old.exists)throw Error('PROFILE_REQUIRED');
   const before={email:old.get('communication.email')===true,sms:old.get('communication.sms')===true};
   if(before.email===body.email&&before.sms===body.sms)return;
   if(body.sms&&!str(old.get('phone')))throw Error('PHONE_REQUIRED');
   const current={email:body.email,sms:body.sms,version:CONSENT_VERSION,locale:body.locale,updatedAt:FieldValue.serverTimestamp()};
   tx.update(p,{communication:current});
   tx.create(ref,{uid:u.uid,before,after:{email:body.email,sms:body.sms},version:CONSENT_VERSION,locale:body.locale,createdAt:FieldValue.serverTimestamp()});
  });return result({ok:true});
 }
 if(action==='profile'){
  const name=str(body.name),company=str(body.company),rawAcronym=typeof body.acronym==='string'?body.acronym:'',acronym=normalizeOrganizationAcronym(rawAcronym);
  const errors=validateCommercialProfile(body,true);
  if(Object.keys(errors).length)return result({error:'INVALID_PROFILE',fields:errors},400);
  if(!slug.test(acronym)||/[^a-z0-9-]/.test(acronym))return fail('INVALID_NEW_ACRONYM');
  const details:Record<string,string>={};
  for(const key of Object.keys(profileLimits)){
   if(key==='name'||key==='company')continue;
   if(body[key]!==undefined)details[key]=str(body[key]);
  }
  details.country=countryCode(details.country);details.province=provinceCode(details.province);
  details.postalCode=normalizeCanadianPostal(details.postalCode)||'';
  if(body.avatar!==undefined){
   if(typeof body.avatar!=='string'||body.avatar.length>120000||(body.avatar!==''&&!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.avatar)))return fail('INVALID_AVATAR');
   details.avatar=body.avatar;
  }
  const claim=db.collection('commercial_acronyms').doc(acronym),history=p.collection('fiscal_address_history').doc();
  await db.runTransaction(async tx=>{const [old,c]=await Promise.all([tx.get(p),tx.get(claim)]);
   const revision=profileRevision(u.uid,old);
   if(!profileRevisionMatches(body.profileRevision,revision))throw Error('PROFILE_REVISION_REQUIRED');
   const next={...old.data(),...details,name,company,acronym,email:u.email};
   const changed=changedFiscalProfileFields(old.data(),next);
   if(old.exists&&changed.length&&!confirmedFiscalProfileChange(body.addressChangeConfirmed,body.confirmedFiscalAddress,next))throw Error('FISCAL_ADDRESS_CHANGE_CONFIRMATION_REQUIRED');
   if(old.exists&&old.get('acronym')!==rawAcronym)throw Error('ACRONYM_IMMUTABLE');
   if(!old.exists&&!validNewOrganizationAcronym(acronym))throw Error('INVALID_NEW_ACRONYM');
   if(c.exists&&c.get('uid')!==u.uid)throw Error('ACRONYM_TAKEN');
   if(!c.exists)tx.create(claim,{uid:u.uid});tx.set(p,{...details,name,company,acronym,email:u.email},{merge:true});
   if(changed.length)tx.create(history,{actorUid:u.uid,kind:old.exists?'address_changed':'address_created',fields:changed,at:FieldValue.serverTimestamp(),previousRevision:revision});
  });return result({ok:true});
 }
 if(action==='notifications'||action==='invoices'){
  const collection=action==='notifications'?'commercial_notifications':'commercial_invoices';
  const rows=await db.collection(collection).where('uid','==',u.uid).limit(501).get();
  if(rows.size>500)return fail('BILLING_HISTORY_LIMIT',409);
  if(action==='notifications')return result({notifications:rows.docs.map(d=>({id:d.id,type:d.get('type'),read:d.get('read')===true,date:d.get('createdAt')?.toMillis?.()??null})).sort((a,b)=>(b.date??0)-(a.date??0))});
  return result({invoices:rows.docs.map(d=>({id:d.id,number:d.get('number')??null,status:d.get('status'),amountDue:d.get('amountDue'),amountPaid:d.get('amountPaid'),currency:d.get('currency'),date:Number(d.get('eventCreated')??0)*1000})).sort((a,b)=>b.date-a.date)});
 }
 if(action==='invoice-adjustments'){
  const invoiceId=str(body.invoiceId);if(!/^in_[A-Za-z0-9]+$/.test(invoiceId)||invoiceId.length>100)return fail('INVALID_INVOICE');
  let stage='ownership',upstreamStatus:number|null=null;
  try{
   return result(await invoiceAdjustments(db,u.uid,invoiceId,async path=>{
    stage=path.startsWith('customers/')?'customer':path.startsWith('invoices/')?'invoice':path.startsWith('credit_notes?')?'credit-notes':path.startsWith('refunds/')?'refund':'unexpected';
    return stripe(path,undefined,undefined,status=>{upstreamStatus=status;});
   }));
  }catch(e){
   const code=e instanceof Error?e.message:'';
   const allowed=['INVOICE_NOT_FOUND','BILLING_BINDING_INVALID','BILLING_RECONCILIATION_REQUIRED','BILLING_HISTORY_LIMIT','SANDBOX_NOT_CONFIGURED','STRIPE_UNAVAILABLE','LIVE_REJECTED'];
   const reason=allowed.includes(code)?code:'UNEXPECTED';
   // Do not record UID, invoice ID, request bodies, upstream responses or credentials.
   if(reason!=='INVOICE_NOT_FOUND')console.warn('commercial.invoice_adjustments',JSON.stringify({stage,reason,upstreamStatus}));
   const diagnostic=upstreamStatus===403?'NX-ADJ-READ-PERMISSION':upstreamStatus===401?'NX-ADJ-AUTH':upstreamStatus===400?'NX-ADJ-UPSTREAM-REQUEST':reason==='INVOICE_NOT_FOUND'?'NX-ADJ-NOT-FOUND':reason==='BILLING_BINDING_INVALID'?'NX-ADJ-BINDING':reason==='BILLING_RECONCILIATION_REQUIRED'?'NX-ADJ-RECONCILIATION':reason==='BILLING_HISTORY_LIMIT'?'NX-ADJ-HISTORY':reason==='LIVE_REJECTED'||reason==='SANDBOX_NOT_CONFIGURED'?'NX-ADJ-ENVIRONMENT':'NX-ADJ-UNAVAILABLE';
   return result({error:reason==='INVOICE_NOT_FOUND'?'INVOICE_NOT_FOUND':'INVOICE_ADJUSTMENTS_UNAVAILABLE',diagnostic},reason==='INVOICE_NOT_FOUND'?404:reason==='BILLING_BINDING_INVALID'||reason==='BILLING_RECONCILIATION_REQUIRED'||reason==='BILLING_HISTORY_LIMIT'?409:503);
  }
 }
 if(action==='notification-read'){
  const id=str(body.id);if(!/^evt_[A-Za-z0-9_]+$/.test(id))return fail('INVALID_NOTIFICATION');
  const ref=db.collection('commercial_notifications').doc(id);
  await db.runTransaction(async tx=>{const n=await tx.get(ref);if(!n.exists||n.get('uid')!==u.uid)throw Error('NOTIFICATION_NOT_FOUND');tx.update(ref,{read:true,readAt:FieldValue.serverTimestamp()});});
  return result({ok:true});
 }
 if(action==='billing-portal'||action==='subscriptions'){
  const locale=str(body.locale);if(!['en','es','fr'].includes(locale))return fail('INVALID_LOCALE');
  const profile=(await p.get()).data();if(!profile)return fail('PROFILE_REQUIRED',409);
  if(action==='subscriptions'){
   const bound=(await db.collection('commercial_billing_customers').doc(u.uid).get()).data();
   if(!bound?.stripeCustomerId)return result({subscriptions:[]});
   const customer=await billingCustomer(db,u.uid,profile,stripe);
   return result({subscriptions:await billingSubscriptions(stripe,customer)});
  }
  const customer=await billingCustomer(db,u.uid,profile,stripe);
  return result({url:await hostedBilling(stripe,customer,origin()+'/'+locale+'/account?section=billing')});
 }
 if(action==='support'){
  const kind=str(body.kind),subject=str(body.subject),description=str(body.description),appId=str(body.appId);
  if(!['support','claim','cancellation'].includes(kind)||subject.length<3||subject.length>160||description.length<5||description.length>2000)return fail('INVALID_REQUEST');
  if(kind==='cancellation'){
   const orders=await db.collection('commercial_orders').where('uid','==',u.uid).limit(501).get();
   if(orders.size>500||!cancellationApplicationIds(orders.docs.map(d=>({status:d.get('status'),billingMode:d.get('billingMode'),applicationIds:d.get('applicationIds')}))).includes(appId))return fail('APPLICATION_NOT_CONTRACTED',409);
  }
  const requestId=str(body.requestId);
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requestId))return fail('SUPPORT_REFRESH_REQUIRED',409);
  const ref=db.collection('commercial_support_requests').doc(createHash('sha256').update(JSON.stringify([u.uid,requestId])).digest('hex'));
  const request={uid:u.uid,email:u.email,kind,subject,description,appId:kind==='cancellation'?appId:null};
  const created=await db.runTransaction(async tx=>{
   const old=await tx.get(ref);
   if(old.exists){if(Object.entries(request).some(([k,v])=>old.get(k)!==v))throw Error('SUPPORT_REQUEST_CONFLICT');return false;}
   tx.create(ref,{...request,status:'OPEN',createdAt:FieldValue.serverTimestamp(),internalNotification:{status:'PENDING',provider:'resend'}});
   return true;
  });
  if(created){
   const notification=await notifySupportRequest(ref.id,kind,{SUPPORT_NOTIFICATIONS_ENABLED:process.env.SUPPORT_NOTIFICATIONS_ENABLED,RESEND_API_KEY:process.env.RESEND_API_KEY,RESEND_FROM_EMAIL:process.env.RESEND_FROM_EMAIL,SUPPORT_NOTIFY_EMAIL:process.env.SUPPORT_NOTIFY_EMAIL});
   // Do not lose or duplicate a saved request when transport or audit update fails.
   // A PENDING record after a crash requires operator review, not an automatic resend.
   await ref.update({internalNotification:{...notification,provider:'resend',checkedAt:FieldValue.serverTimestamp()}}).catch(()=>{});
  }
  return result({id:ref.id},created?201:200);
 }
 if(action==='resume-checkout'){
  const orderId=typeof body.orderId==='string'?body.orderId:'';
  if(!/^[a-f0-9]{64}$/.test(orderId))return fail('INVALID_ORDER');
  const order=(await db.collection('commercial_orders').doc(orderId).get()).data();
  if(!order||order.uid!==u.uid)return fail('ORDER_NOT_FOUND',404);
  if(!resumableCommercialOrder(order,u.uid,CONSENT_VERSION))return fail('ORDER_REQUIRES_REVIEW',409);
  const current=(await p.get()).data();
  if(!current||!sameDeclaredTaxAddress(order.taxPolicy,commercialTaxPolicy(current))||(order.declaredFiscalLine2??'')!==fiscalProfileAddress(current).address2)return fail('ORDER_REQUIRES_REVIEW',409);
  await verifyKnownCheckoutAddress(db,u.uid,order.stripeCustomerId,order.taxPolicy,order.declaredFiscalLine2??'');
  // A reserved order is never added to a new cart. Resume only the existing
  // authenticated Stripe session; missing/expired sessions require reconciliation.
  const s=await stripe('checkout/sessions/'+encodeURIComponent(order.stripeSessionId));
  const url=openCheckoutUrl(s,order,orderId);
  if(!url)return fail('ORDER_REQUIRES_REVIEW',409);
  return result({url});
 }
 if(action==='checkout'||action==='tax-quote'){
  const locale=str(body.locale);if(!['en','es','fr'].includes(locale)||!Array.isArray(body.applicationIds)||body.applicationIds.length<1||body.applicationIds.length>50||new Set(body.applicationIds).size!==body.applicationIds.length||body.applicationIds.some((id:unknown)=>typeof id!=='string'||!/^[a-z][a-z0-9-]{1,38}$/.test(id)))return fail('INVALID_SELECTION');
  const items=await catalog();
  const selected=items.filter(i=>body.applicationIds.includes(i.id));
  if(selected.length!==body.applicationIds.length)return fail('CATALOG_UNAVAILABLE',503);
  const subtotal=selected.reduce((sum,item)=>sum+item.amount,0);
  const applicationIds=selected.map(i=>i.id).sort();
  const profileSnap=await p.get(),profile=profileSnap.data();if(!profile)return fail('PROFILE_REQUIRED',409);
  const revision=profileRevision(u.uid,profileSnap);
  if(!profileRevisionMatches(body.profileRevision,revision))return fail('PROFILE_REVISION_REQUIRED',409);
  const errors=validateCommercialProfile(profile,true);const billingLegalName=legalBillingName(profile.legalName);
  if(Object.keys(errors).length||!billingLegalName)return result({error:'PROFILE_REQUIRED',fields:errors},409);
  const taxPolicy=commercialTaxPolicy(profile),declaredFiscalLine2=fiscalProfileAddress(profile).address2;if(!taxPolicy)return fail('TAX_JURISDICTION_NOT_CONFIGURED',409);
  if(action==='tax-quote'){
   const previous=await db.collection('commercial_orders').where('uid','==',u.uid).limit(501).get();
   if(previous.size>500)return fail('BILLING_RECONCILIATION_REQUIRED',409);
   const reserved=reservedApplicationIds(previous.docs.map(d=>({status:d.get('status'),applicationIds:d.get('applicationIds')})));
   if(applicationIds.some(id=>reserved.has(id)))return fail('APPLICATION_ALREADY_ORDERED',409);
   return result({...await quoteTax(stripe,taxPolicy,selected,declaredFiscalLine2),taxPolicy,declaredFiscalLine2,profileRevision:revision});
  }
  if(body.termsAccepted!==true||body.termsVersion!==CONSENT_VERSION)return fail('TERMS_REQUIRED',409);
  if(!confirmedDeclaredTaxAddress(body.billingAddressConfirmed,body.confirmedTaxPolicy,taxPolicy)||body.confirmedFiscalLine2!==declaredFiscalLine2)return fail('BILLING_ADDRESS_CONFIRMATION_REQUIRED',409);
  const applicationPriceBindings=buildApplicationPriceBindings(selected);
  const customer=await billingCustomer(db,u.uid,profile,stripe,true);
  await verifyKnownCheckoutAddress(db,u.uid,customer,taxPolicy,declaredFiscalLine2);
  const orderId=createHash('sha256').update('sandbox-v1:'+u.uid+':'+applicationIds.join(',')).digest('hex'),ref=db.collection('commercial_orders').doc(orderId);
  const order=await db.runTransaction<FirebaseFirestore.DocumentData>(async tx=>{const [old,currentProfile]=await Promise.all([tx.get(ref),tx.get(p)]);if(!profileRevisionMatches(revision,profileRevision(u.uid,currentProfile))||!sameDeclaredTaxAddress(commercialTaxPolicy(currentProfile.data()??null),taxPolicy)||fiscalProfileAddress(currentProfile.data()).address2!==declaredFiscalLine2)throw Error('BILLING_ADDRESS_CONFIRMATION_REQUIRED');if(old.exists){const existing=old.data()!;if(existing.status==='pending_test'&&existing.terms?.version!==CONSENT_VERSION)throw Error('ORDER_REQUIRES_REVIEW');return existing;}
   const previous=await tx.get(db.collection('commercial_orders').where('uid','==',u.uid).limit(501));
   if(previous.size>500||previous.docs.some(d=>['paid_test','pending_test','paid_review_test'].includes(d.get('status'))&&Array.isArray(d.get('applicationIds'))&&d.get('applicationIds').some((id:string)=>applicationIds.includes(id))))throw Error('APPLICATION_ALREADY_ORDERED');
   const customerSnapshot={name:profile.name,company:profile.company,acronym:profile.acronym,email:u.email};
   const value={terms:{version:CONSENT_VERSION,locale,acceptedBy:u.uid,acceptedAt:FieldValue.serverTimestamp()},billingMode:'subscription',uid:u.uid,profile:customerSnapshot,billingLegalName,stripeCustomerId:customer,applicationIds,subtotal,taxPolicy,declaredFiscalLine2,currency:'cad',priceIds:selected.map(i=>i.priceId),applicationPriceBindings,status:'pending_test',createdAt:FieldValue.serverTimestamp()};tx.create(ref,value);return value;
  });
  if(order.status!=='pending_test')return fail('ORDER_ALREADY_PAID',409);
  if(!sameDeclaredTaxAddress(order.taxPolicy,taxPolicy)||(order.declaredFiscalLine2??'')!==declaredFiscalLine2)return fail('ORDER_REQUIRES_REVIEW',409);
  if(order.stripeSessionId){if(!resumableCommercialOrder(order,u.uid,CONSENT_VERSION))return fail('ORDER_REQUIRES_REVIEW',409);const s=await stripe('checkout/sessions/'+encodeURIComponent(order.stripeSessionId));const url=openCheckoutUrl(s,order,orderId);return url?result({url}):fail('ORDER_REQUIRES_REVIEW',409);}
  if(!sameDeclaredTaxAddress(order.taxPolicy,taxPolicy)||(order.declaredFiscalLine2??'')!==declaredFiscalLine2||order.billingLegalName!==billingLegalName||order.stripeCustomerId!==customer||order.billingMode!=='subscription'||order.subtotal!==subtotal||JSON.stringify(order.priceIds)!==JSON.stringify(selected.map(i=>i.priceId)))return fail('ORDER_REQUIRES_REVIEW',409);
  const base=origin()+'/'+locale+'/account';
  const form=new URLSearchParams({mode:'subscription',customer,'automatic_tax[enabled]':'true',billing_address_collection:'required','customer_update[address]':'auto','subscription_data[metadata][orderId]':orderId,client_reference_id:orderId,'metadata[orderId]':orderId,'payment_method_types[0]':'card',locale,success_url:base+'?checkout=returned&order='+orderId,cancel_url:base+'?checkout=cancelled'});
  selected.forEach((item,index)=>{form.set('line_items['+index+'][price]',item.priceId);form.set('line_items['+index+'][quantity]','1');});
  const s=await stripe('checkout/sessions',form,'nx-sandbox-'+orderId);
  if(!/^cs_test_/.test(s.id)||typeof s.url!=='string')return fail('INVALID_CHECKOUT',503);
  if(s.amount_subtotal!==subtotal||s.currency!=='cad'||s.automatic_tax?.enabled!==true)return fail('TAX_AMOUNT_MISMATCH',503);
  await ref.update({stripeSessionId:s.id});return result({url:s.url});
 }
 return fail('NOT_FOUND',404);
 }catch(e){const c=e instanceof Error?e.message:'';if(['ACRONYM_IMMUTABLE','ACRONYM_TAKEN','ORDER_MISMATCH','APPLICATION_ALREADY_ORDERED','BILLING_RECONCILIATION_REQUIRED','BILLING_CONFIGURATION_REVIEW','BILLING_BINDING_INVALID','BILLING_LEGAL_NAME_REVIEW','BILLING_ADDRESS_CONFIRMATION_REQUIRED','PROFILE_REVISION_REQUIRED','FISCAL_ADDRESS_CHANGE_CONFIRMATION_REQUIRED','BILLING_ADDRESS_REVIEW_REQUIRED','SUPPORT_REQUEST_CONFLICT'].includes(c))return fail(c,409);if(['PROFILE_REQUIRED','PHONE_REQUIRED','ORDER_REQUIRES_REVIEW'].includes(c))return fail(c,409);if(c==='INVALID_NEW_ACRONYM')return fail(c,400);if(c==='NOTIFICATION_NOT_FOUND'||c==='INVOICE_NOT_FOUND')return fail(c,404);if(c==='AUTH_FAILED')return fail(c,401);return fail('PORTAL_UNAVAILABLE',503);}
}
