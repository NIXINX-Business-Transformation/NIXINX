// UX-03: unmounted Firestore adapter. No trigger, authorization or historical replay.
import {randomUUID} from 'node:crypto';
import {FieldValue,Timestamp,getFirestore} from 'firebase-admin/firestore';
import type {App} from 'firebase-admin/app';
import {describeCommercialCase,type Source,type Case,type CaseStore,type Result} from './commercial-case-intake';
const keyPattern=/^DEV-[1-9][0-9]{0,19}$/;
const idPattern=/^[1-9][0-9]{0,19}$/;
const attemptPattern=/^[a-f0-9-]{36}$/;
function linked(v:Record<string,unknown>):v is Record<string,unknown>&{issueKey:string;issueId:string}{
 return typeof v.issueKey==='string'&&keyPattern.test(v.issueKey)&&typeof v.issueId==='string'&&idPattern.test(v.issueId);
}
function verifySource(source:Source,data:FirebaseFirestore.DocumentData|undefined){
 if(!data||!(data.createdAt instanceof Timestamp))throw Error('CASE_SOURCE_UNVERIFIED');
 if(source.kind==='consultation')throw Error('CONSULTATION_CONSENT_GATE_PENDING');
 if(source.kind==='lead'){
  if(data.source!=='nixinx.com'||data.schemaVersion!==1||data.status!=='new'||!(data.consentAt instanceof Timestamp))throw Error('CASE_SOURCE_UNVERIFIED');
 }else if(data.kind!==source.kind||data.status!=='OPEN'||typeof data.uid!=='string'||!data.uid)throw Error('CASE_SOURCE_UNVERIFIED');
}
function binding(source:Source,value:unknown){
 const c=describeCommercialCase(source);
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('CASE_BINDING_CONFLICT');
 const b=value as Record<string,unknown>;
 if(b.schemaVersion!==1||b.reference!==c.reference||b.category!==c.category||typeof b.attempt!=='string'||!attemptPattern.test(b.attempt))throw Error('CASE_BINDING_CONFLICT');
 return b;
}
// Only an authorized, newly persisted event may invoke this adapter. Caller must
// enforce project privacy, consent/purpose, identity and event admission before invocation.
export function firestoreCommercialCaseStore(app:App):CaseStore{
 if(app.options.projectId!=='nixinx-bt')throw Error('CASE_DATABASE_UNVERIFIED');
 const db=getFirestore(app);
 return {
  async reserve(source:Source,record:Case){
   const canonical=describeCommercialCase(source);
   if(record.reference!==canonical.reference||record.category!==canonical.category||record.summary!==canonical.summary||record.description!==canonical.description)throw Error('CASE_BINDING_CONFLICT');
   const ref=db.collection(source.collection).doc(source.id);
   const attempt=randomUUID();
   return db.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists)throw Error('CASE_SOURCE_UNVERIFIED');
    const data=snap.data();
    if(data&&Object.prototype.hasOwnProperty.call(data,'jiraCase')){
     const b=binding(source,data.jiraCase);
     if(b.status==='LINKED'&&linked(b))return {status:'LINKED' as const,issueKey:b.issueKey,issueId:b.issueId};
     if(b.status==='PENDING'||b.status==='REVIEW')return {status:'REVIEW' as const};
     throw Error('CASE_BINDING_CONFLICT');
    }
    verifySource(source,data);
    tx.update(ref,{jiraCase:{schemaVersion:1,reference:canonical.reference,category:canonical.category,attempt,status:'PENDING',reservedAt:FieldValue.serverTimestamp()}});
    return {status:'RESERVED' as const,attempt};
   });
  },
  async finalize(source:Source,reference:string,attempt:string,result:Result){
   if(describeCommercialCase(source).reference!==reference||!attemptPattern.test(attempt))throw Error('CASE_BINDING_CONFLICT');
   if(result.status!=='REVIEW'&&(result.status!=='LINKED'||!linked(result)))throw Error('CASE_BINDING_CONFLICT');
   const ref=db.collection(source.collection).doc(source.id);
   await db.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const b=binding(source,snap.data()?.jiraCase);
    if(!snap.exists||b.attempt!==attempt||b.status!=='PENDING')throw Error('CASE_BINDING_CONFLICT');
    tx.update(ref,{'jiraCase.status':result.status,'jiraCase.finalizedAt':FieldValue.serverTimestamp(),...(result.status==='LINKED'?{'jiraCase.issueKey':result.issueKey,'jiraCase.issueId':result.issueId}:{})});
   });
  }
 };
}
