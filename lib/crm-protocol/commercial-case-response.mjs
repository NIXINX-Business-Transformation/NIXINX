// Shared strict wire projection. No transport or authorization in this module.
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// Wire compatibility only; the source resolver still denies consultation until consent is verified.
const categories=new Set(['lead','consultation','support','claim','cancellation']);
const states=new Set(['OPEN','IN_PROGRESS','WAITING','ESCALATED','DONE','UNKNOWN']);
const validId=v=>typeof v==='string'&&/^\d{1,20}$/.test(v);
const validKey=v=>typeof v==='string'&&/^DEV-[1-9][0-9]{0,19}$/.test(v);
export function projectCaseResponse(raw,{key,operation}={}){
 const transitions=operation==='case.transitions.read';
 if(!validKey(key)||(!transitions&&operation!=='case.read')||!exact(raw,transitions?['status','record','transitions']:['status','record'])||raw.status!=='OK')throw Error('CRM_INVALID_CASE');
 const row=raw.record;
 if(!exact(row,['key','category','state','updated'])||row.key!==key||!categories.has(row.category)||!states.has(row.state)||typeof row.updated!=='string'||row.updated.length>64||!Number.isFinite(Date.parse(row.updated)))throw Error('CRM_INVALID_CASE');
 const record=Object.freeze({key,category:row.category,state:row.state,updated:new Date(row.updated).toISOString()});
 if(!transitions)return Object.freeze({status:'OK',record});
 if(!Array.isArray(raw.transitions)||raw.transitions.length>100)throw Error('CRM_INVALID_CASE');
 const seen=new Set();
 const items=raw.transitions.map(t=>{
  if(!exact(t,['id','targetState','requiresInput'])||!validId(t.id)||seen.has(t.id)||!states.has(t.targetState)||typeof t.requiresInput!=='boolean')throw Error('CRM_INVALID_CASE');
  seen.add(t.id);return Object.freeze({id:t.id,targetState:t.targetState,requiresInput:t.requiresInput});
 });
 return Object.freeze({status:'OK',record,transitions:Object.freeze(items)});
}
