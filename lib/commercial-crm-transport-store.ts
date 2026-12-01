// Unmounted UX-03 transport-only state, proposed collection not provisioned.
import {createHash,randomBytes} from 'node:crypto';
import type {App} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
const COLLECTION='commercial_crm_transport_state';
const SUBJECT='111101632702108899366';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CURSOR=/^[A-Za-z0-9_-]{43}$/;
type Identity=Readonly<{projectId:string;uid:string;issuer:string;subject:string}>;
type Nonce={workloadSubject:string;requestId:string;expiresAt:number};
type CursorInput={identity:Identity;cursor:string};
type IssueInput={identity:Identity;upstreamToken:string};
const digest=(parts:unknown[])=>createHash('sha256').update(JSON.stringify(parts),'utf8').digest('hex');
const validTime=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const validUpstream=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=4096&&!/[\r\n\x00]/.test(v);
function owner(i:Identity):string|null{
 if(!i||i.projectId!=='nixinx-crm'||i.issuer!=='https://accounts.google.com'||typeof i.uid!=='string'||!i.uid.length||i.uid.length>128||typeof i.subject!=='string'||!/^[0-9]{1,255}$/.test(i.subject))return null;
 return digest(['owner-v1',i.projectId,i.uid,i.issuer,i.subject]);
}
export function createCrmTransportStore({app,approved,clock=()=>Math.floor(Date.now()/1000)}:{app:App;approved:boolean;clock?:()=>number}){
 if(approved!==true||app.options.projectId!=='nixinx-bt')throw Error('CRM_TRANSPORT_STORE_UNAPPROVED');
 const collection=getFirestore(app).collection(COLLECTION);
 const now=()=>{const v=clock();if(!validTime(v))throw Error('CRM_INVALID_CLOCK');return v;};
 async function resolveCursor({identity,cursor}:CursorInput):Promise<string|null>{
  const ownerHash=owner(identity);
  if(!ownerHash||typeof cursor!=='string'||!CURSOR.test(cursor))return null;
  const snap=await collection.doc('cursor-'+digest(['cursor-v1',cursor])).get();
  const row=snap.data();
  if(!snap.exists||!row||row.version!==1||row.kind!=='cursor'||row.ownerHash!==ownerHash||!(row.expiresAt instanceof Timestamp)||row.expiresAt.seconds<=now()||!validUpstream(row.upstreamToken))return null;
  return row.upstreamToken;
 }
 return {
  async reserveOnce({workloadSubject,requestId,expiresAt}:Nonce):Promise<boolean>{
   const t=now();
   if(workloadSubject!==SUBJECT||typeof requestId!=='string'||!UUID.test(requestId)||!validTime(expiresAt)||expiresAt<=t||expiresAt>t+72)return false;
   const ref=collection.doc('nonce-'+digest(['nonce-v1',workloadSubject,requestId]));
   // DocumentReference.create uses the server-side exists=false precondition:
   // one atomic create, not a preliminary read plus a transaction. Never
   // overwrite, even if expired. Any failed/ambiguous commit denies admission.
   // The distinct durable pilot write reservations below remain transactional.
   try{
    if(expiresAt<=now())return false;
    await ref.create({version:1,kind:'nonce',expiresAt:Timestamp.fromMillis(expiresAt*1000)});
    // A slow commit can complete beyond the acceptance window. Preserve
    // the consumed nonce and deny; do not delete or retry it.
    return expiresAt>now();
   }catch{return false;}
  },
  // One stable synthetic intent, independent of transport request nonces.
  async reservePilotTransition({identity,reference,expiresAt,transitionId='11'}:{identity:Identity;reference:string;expiresAt:number;transitionId?:string}):Promise<boolean>{
   const ownerHash=owner(identity),t=now();
   if(!ownerHash||!['11','21'].includes(transitionId)||!/^NXCASE-V1-[a-f0-9]{64}$/.test(reference)||!validTime(expiresAt)||expiresAt<=t||expiresAt>t+172800)return false;
   const ref=collection.doc('pilot-transition-'+digest(['pilot-transition-v1',reference,transitionId]));
   const reserved=await getFirestore(app).runTransaction(async tx=>{
    const current=await tx.get(ref);
    if(current.exists||expiresAt<=now())return false;
    if(transitionId==='21'){
     const prior=await tx.get(collection.doc('pilot-transition-'+digest(['pilot-transition-v1',reference,'11'])));
     const row=prior.data();
     if(!prior.exists||row?.version!==1||row.kind!=='pilot-transition'||row.ownerHash!==ownerHash||row.status!=='APPLIED'||!(row.finishedAt instanceof Timestamp))return false;
    }
    if(expiresAt<=now())return false;
    tx.create(ref,{version:1,kind:'pilot-transition',ownerHash,status:'RESERVED',createdAt:Timestamp.fromMillis(t*1000),expiresAt:Timestamp.fromMillis(expiresAt*1000)});
    return true;
   });
   if(reserved&&transitionId==='21')console.info('[CRM_PILOT] PRIOR_TRANSITION_APPLIED_VERIFIED');
   return reserved;
  },
  async finalizePilotTransition({identity,reference,status,transitionId='11'}:{identity:Identity;reference:string;status:string;transitionId?:string}):Promise<boolean>{
   const ownerHash=owner(identity);
   if(!ownerHash||!['11','21'].includes(transitionId)||!/^NXCASE-V1-[a-f0-9]{64}$/.test(reference)||!['APPLIED','REVIEW','DENIED','STALE','UNAVAILABLE'].includes(status))return false;
   const ref=collection.doc('pilot-transition-'+digest(['pilot-transition-v1',reference,transitionId]));
   return getFirestore(app).runTransaction(async tx=>{
    const current=await tx.get(ref),row=current.data();
    if(!current.exists||row?.version!==1||row.kind!=='pilot-transition'||row.ownerHash!==ownerHash||row.status!=='RESERVED')return false;
    tx.update(ref,{status,finishedAt:Timestamp.fromMillis(now()*1000)});return true;
   });
  },
  async issueCursor({identity,upstreamToken}:IssueInput):Promise<string>{
   const ownerHash=owner(identity);
   if(!ownerHash||!validUpstream(upstreamToken))throw Error('CRM_INVALID_CURSOR');
   const cursor=randomBytes(32).toString('base64url');
   if(cursor===upstreamToken)throw Error('CRM_INVALID_CURSOR');
   await collection.doc('cursor-'+digest(['cursor-v1',cursor])).create({version:1,kind:'cursor',ownerHash,upstreamToken,expiresAt:Timestamp.fromMillis((now()+300)*1000)});
   return cursor;
  },
  resolveCursor,
  async ownsCursor(input:CursorInput):Promise<boolean>{return (await resolveCursor(input))!==null;}
 };
}
