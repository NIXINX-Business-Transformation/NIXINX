// UX-03 candidate: read existing source bindings only. No collection, index,
// write, credential, route or automatic reconciliation created by this module.
import type {App} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {describeCommercialCase,type Source} from './commercial-case-intake';
import {findCommercialCaseEvidence} from './commercial-case-reconciliation';
import type {Config} from './commercial-request-queue';

type Identity=Readonly<{projectId:string;uid:string;issuer:string;subject:string}>;
type Category=Source['kind'];
type Input={identity:Identity;key:string;reference:string;category:Category};
type Options={
 app:App;
 // Explicit per-source authorization, evaluated against current original data.
 authorizeSource:(identity:Identity,source:Source,data:Readonly<FirebaseFirestore.DocumentData>)=>Promise<boolean>;
 // Trusted existing Comercial OAuth config, obtained only after authorization.
 getJiraConfig:()=>Promise<Config>;
};
const keyPattern=/^DEV-[1-9][0-9]{0,19}$/;
const issueIdPattern=/^[1-9][0-9]{0,19}$/;
const referencePattern=/^NXCASE-V1-[a-f0-9]{64}$/;
const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function sourceFor(collection:string,id:string,category:Category):Source|null{
 if(collection==='marketing_leads'&&category==='lead')return {collection,id,kind:category};
 if(collection==='commercial_support_requests'&&(category==='support'||category==='claim'||category==='cancellation'))return {collection,id,kind:category};
 return null;
}
function verifyCurrentSource(source:Source,data:FirebaseFirestore.DocumentData):boolean{
 if(!(data.createdAt instanceof Timestamp))return false;
 if(source.kind==='lead')return data.source==='nixinx.com'&&data.schemaVersion===1&&data.consentAt instanceof Timestamp;
 if(source.kind==='consultation')return false; // Consent remains unaccredited.
 return data.kind===source.kind&&typeof data.uid==='string'&&data.uid.length>0;
}

export function createCommercialBindingResolver({app,authorizeSource,getJiraConfig}:Options){
 if(app.options.projectId!=='nixinx-bt'||typeof authorizeSource!=='function'||typeof getJiraConfig!=='function')throw Error('BINDING_RESOLVER_UNCONFIGURED');
 const db=getFirestore(app);
 return async ({identity,key,reference,category}:Input):Promise<boolean>=>{
  if(!identity||identity.projectId!=='nixinx-crm'||identity.issuer!=='https://accounts.google.com'||typeof identity.uid!=='string'||!identity.uid.length||identity.uid.length>128||typeof identity.subject!=='string'||!/^[0-9]{1,255}$/.test(identity.subject)||typeof key!=='string'||!keyPattern.test(key)||typeof reference!=='string'||!referencePattern.test(reference)||!['lead','support','claim','cancellation'].includes(category))return false;
  // Check every existing source collection for duplicate reference or issue-key
  // bindings, including consultation; never trust a category-supplied collection.
  // Bound each equality query to two results; ambiguity is denial, not first match.
  const collections=['marketing_leads','commercial_support_requests','marketing_assessment_notifications'] as const;
  const matches=await Promise.all(collections.flatMap(collection=>['jiraCase.reference','jiraCase.issueKey'].map(field=>db.collection(collection).where(field,'==',field==='jiraCase.reference'?reference:key).limit(2).get().then(s=>({collection,field,docs:s.docs})))));
  const refs=matches.filter(x=>x.field==='jiraCase.reference').flatMap(x=>x.docs.map(doc=>({collection:x.collection,doc})));
  const keys=matches.filter(x=>x.field==='jiraCase.issueKey').flatMap(x=>x.docs.map(doc=>({collection:x.collection,doc})));
  if(refs.length!==1||keys.length!==1||refs[0].collection!==keys[0].collection||refs[0].doc.id!==keys[0].doc.id)return false;
  const {collection,doc}=refs[0];
  const source=sourceFor(collection,doc.id,category);
  if(!source)return false;
  try{if(describeCommercialCase(source).reference!==reference)return false;}catch{return false;}
  // Re-read exact original after candidate lookup; do not return any data.
  const current=await doc.ref.get();
  const data=current.data(),b=data?.jiraCase;
  if(!current.exists||!data||!verifyCurrentSource(source,data)||!object(b)||b.schemaVersion!==1||b.status!=='LINKED'||b.reference!==reference||b.category!==category||b.issueKey!==key||typeof b.issueId!=='string'||!issueIdPattern.test(b.issueId)||typeof b.attempt!=='string'||!attemptPattern.test(b.attempt))return false;
  if(await authorizeSource(identity,source,data)!==true)return false;
  // Reuse existing read-only Jira reconciliation, including immutable issue ID,
  // project/desk/type evidence. No new Jira query implementation.
  const evidence=await findCommercialCaseEvidence(await getJiraConfig(),source);
  return evidence.status==='CANDIDATE'&&evidence.issueKey===key&&evidence.issueId===b.issueId&&evidence.reference===reference;
 };
}
