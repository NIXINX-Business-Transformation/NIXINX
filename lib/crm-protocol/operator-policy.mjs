// Unmounted policy. Only accept identity produced by the trusted server verifier.
export const CRM_PROJECT_ID = 'nixinx-crm';
export const GOOGLE_ISSUER = 'https://accounts.google.com';
const validUid = v => typeof v === 'string' && v.length > 0 && v.length <= 128;
const validSubject = v => typeof v === 'string' && /^[0-9]{1,255}$/.test(v);
export function canReadCommercialQueue({verifiedIdentity:i, approvedOperators, enabled}={}) {
  if (enabled !== true || !i || i.projectId !== CRM_PROJECT_ID ||
      i.issuer !== GOOGLE_ISSUER || !validUid(i.uid) || !validSubject(i.subject) ||
      !Array.isArray(approvedOperators)) return false;
  const matches = approvedOperators.filter(o => o && o.projectId === CRM_PROJECT_ID &&
    (o.uid === i.uid || (o.issuer === i.issuer && o.subject === i.subject)));
  if (matches.length !== 1) return false;
  const o = matches[0];
  return o.uid === i.uid && o.issuer === i.issuer && o.subject === i.subject &&
    o.active === true && o.role === 'commercial-operator';
}

// Candidate only: additional explicit capabilities on the SAME approved
// operator entry, not a new registry or an implicit grant from queue access.
// No persistence format or real grant is authorized by this helper.
const readOperations=new Set(['queue.read','case.read','case.transitions.read']);
const sourceCategories=new Set(['lead','support','claim','cancellation']);
const validKey=v=>typeof v==='string'&&/^DEV-[1-9][0-9]{0,19}$/.test(v);
export function canReadCommercialOperation({verifiedIdentity,approvedOperators,enabled,operation,key}={}){
 if(!canReadCommercialQueue({verifiedIdentity,approvedOperators,enabled})||!readOperations.has(operation))return false;
 if(operation==='queue.read'?key!==undefined:!validKey(key))return false;
 const operator=approvedOperators.find(o=>o?.projectId===CRM_PROJECT_ID&&o.uid===verifiedIdentity.uid&&o.issuer===verifiedIdentity.issuer&&o.subject===verifiedIdentity.subject);
 const grants=operator?.readOperations;
 if(!Array.isArray(grants)||grants.some(v=>!readOperations.has(v))||new Set(grants).size!==grants.length)return false;
 return grants.includes(operation)&&(operation!=='case.transitions.read'||grants.includes('case.read'));
}
// Category grant is independent from operation and never authorizes access
// to a particular source on its own. Comercial must also verify the current
// original source, consent, binding and case-specific scope.
export function canConsiderCommercialSource({verifiedIdentity,approvedOperators,enabled,operation,key,category}={}){
 if(!sourceCategories.has(category)||!canReadCommercialOperation({verifiedIdentity,approvedOperators,enabled,operation,key}))return false;
 const operator=approvedOperators.find(o=>o?.projectId===CRM_PROJECT_ID&&o.uid===verifiedIdentity.uid&&o.issuer===verifiedIdentity.issuer&&o.subject===verifiedIdentity.subject);
 const scopes=operator?.readSourceCategories;
 if(!Array.isArray(scopes)||scopes.some(v=>!sourceCategories.has(v))||new Set(scopes).size!==scopes.length)return false;
 return scopes.includes(category);
}


// Unmounted candidate: validate a trusted server-side registry snapshot.
// Storage format/location, actual enrollment, grants and runtime remain pending.
export function validatePrivateOperatorRegistry(rows){
 const fail=()=>{throw Error('CRM_OPERATOR_REGISTRY_INVALID')};
 if(!Array.isArray(rows))return fail();
 const keys=['projectId','uid','issuer','subject','active','role','readOperations','readSourceCategories'];
 const uids=new Set(),subjects=new Set();
 const result=[];
 for(const o of rows){
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k))||
     o.projectId!==CRM_PROJECT_ID||o.issuer!==GOOGLE_ISSUER||!validUid(o.uid)||!validSubject(o.subject)||
     typeof o.active!=='boolean'||o.role!=='commercial-operator'||
     !Array.isArray(o.readOperations)||[...o.readOperations].some(v=>!readOperations.has(v))||new Set(o.readOperations).size!==o.readOperations.length||
     !Array.isArray(o.readSourceCategories)||[...o.readSourceCategories].some(v=>!sourceCategories.has(v))||new Set(o.readSourceCategories).size!==o.readSourceCategories.length||
     (o.readOperations.includes('case.transitions.read')&&!o.readOperations.includes('case.read'))||
     uids.has(o.uid)||subjects.has(o.subject))return fail();
  uids.add(o.uid);subjects.add(o.subject);
  result.push(Object.freeze({projectId:o.projectId,uid:o.uid,issuer:o.issuer,subject:o.subject,active:o.active,role:o.role,readOperations:Object.freeze([...o.readOperations]),readSourceCategories:Object.freeze([...o.readSourceCategories])}));
 }
 return Object.freeze(result);
}


// Candidate decoder for private server configuration, not a storage decision.
// Never accept a registry from a browser, token, request or public env var.
export function decodePrivateOperatorRegistry(raw){
 if(typeof raw!=='string'||raw.length===0||Buffer.byteLength(raw,'utf8')>32768)throw Error('CRM_OPERATOR_REGISTRY_INVALID');
 try{return validatePrivateOperatorRegistry(JSON.parse(raw));}
 catch{throw Error('CRM_OPERATOR_REGISTRY_INVALID');}
}
