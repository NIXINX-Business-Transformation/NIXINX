// Unmounted HTTP boundary for the existing Comercial receiver. No route imports it.
import {QUEUE_ENDPOINT,authorizeCaseRequest,authorizeTransitionRequest} from './crm-protocol/commercial-queue-protocol.mjs';
import {projectCaseResponse} from './crm-protocol/commercial-case-response.mjs';
import {receiveCrmQueue,readAuthorizedCrmQueue} from './commercial-crm-queue-receiver.mjs';
const MAX=24576;
const BODY_READ_TIMEOUT_MS=5000;
const authPattern=/^Bearer ([A-Za-z0-9._~+\/=-]{1,16384})$/;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function envelopeOf(request){
 const length=request.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX))throw Error('INVALID_BODY');
 if(!request.body)throw Error('INVALID_BODY');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,raw='',timer;
 const deadline=performance.now()+BODY_READ_TIMEOUT_MS;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('INVALID_BODY')),BODY_READ_TIMEOUT_MS);});
 try{
  while(true){
   if(performance.now()>=deadline)throw Error('INVALID_BODY');
   const {done,value}=await Promise.race([reader.read(),timeout]);
   if(performance.now()>=deadline)throw Error('INVALID_BODY');
   if(done)break;
   bytes+=value.byteLength;
   if(bytes>MAX)throw Error('INVALID_BODY');
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
  if(length!==null&&Number(length)!==bytes)throw Error('INVALID_BODY');
  return JSON.parse(raw);
 }catch(error){
  // Cancellation settles pending reads; do not await an untrusted source's cancel promise.
  void reader.cancel().catch(()=>{});
  throw error;
 }finally{clearTimeout(timer);reader.releaseLock();}
}
export function createCrmQueueHttpHandler({enabled,privacyVerified,deps,pilotWorkspaceKey}={}){
 return async request=>{
  if(enabled!==true||privacyVerified!==true)return reply(503,{status:'UNAVAILABLE'});
  if(request.method!=='POST'||request.url!==QUEUE_ENDPOINT)return reply(404,{status:'UNAVAILABLE'});
  if(request.headers.has('origin')||request.headers.has('content-encoding')||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(400,{status:'INVALID_REQUEST'});
  const match=authPattern.exec(request.headers.get('authorization')??'');
  if(!match)return reply(403,{status:'DENIED'});
  let envelope;
  try{envelope=await envelopeOf(request);}catch{return reply(400,{status:'INVALID_REQUEST'});}
  try{
   let result;
   if(envelope?.operation==='case.transition.execute'){
    if(typeof deps?.authorizeTransitionWrite!=='function'||typeof deps?.executeTransition!=='function')return reply(403,{status:'DENIED'});
    const authorized=await authorizeTransitionRequest({enabled,envelope,workloadProof:match[1],verifyWorkloadProof:deps.verifyWorkloadProof,verifyOperatorProof:deps.verifyOperatorProof,loadCommercialOperators:deps.loadCommercialOperators,reserveOnce:deps.reserveOnce,authorizeTransitionWrite:deps.authorizeTransitionWrite});
    if(!authorized)return reply(403,{status:'DENIED'});
    try{
     const outcome=await deps.executeTransition(authorized);
     if(outcome&&Object.keys(outcome).length===1&&['DENIED','STALE','UNAVAILABLE','REVIEW'].includes(outcome.status))return reply(200,{status:outcome.status});
     if(!outcome||Object.keys(outcome).length!==2||outcome.status!=='APPLIED')return reply(200,{status:'REVIEW'});
     const record=projectCaseResponse({status:'OK',record:outcome.record},{key:authorized.key,operation:'case.read'}).record;
     if((authorized.transitionId==='21'&&(record.category!=='lead'||record.state!=='DONE'))||record.state==='UNKNOWN'||record.state===authorized.expectedState||record.updated===authorized.expectedUpdated)return reply(200,{status:'REVIEW'});
     return reply(200,{status:'APPLIED',record});
    }catch{return reply(200,{status:'REVIEW'});}
   }else if(envelope?.operation==='workspace.case.read'||envelope?.operation==='workspace.transitions.read'){
    // Only the existing server-owned single synthetic scope can use the
    // composed read. No cursor, new grant, mutation, or new endpoint.
    if(!pilotWorkspaceKey||envelope.key!==pilotWorkspaceKey||typeof deps?.readCase!=='function'||typeof deps?.authorizeCaseOperation!=='function')return reply(403,{status:'DENIED'});
    const authorized=await authorizeCaseRequest({enabled,envelope,workloadProof:match[1],verifyWorkloadProof:deps.verifyWorkloadProof,verifyOperatorProof:deps.verifyOperatorProof,loadCommercialOperators:deps.loadCommercialOperators,reserveOnce:deps.reserveOnce,authorizeCaseOperation:deps.authorizeCaseOperation,pilotWorkspaceKey});
    if(!authorized)return reply(403,{status:'DENIED'});
    const queue=await readAuthorizedCrmQueue({authorized:{identity:authorized.identity,cursor:null,operation:'queue.read'},deps});
    if(queue.status!=='OK'||queue.page.nextPageToken!==undefined||queue.page.items.length!==1||queue.page.items[0].key!==authorized.key)return reply(403,{status:'DENIED'});
    const operation=authorized.operation==='workspace.transitions.read'?'case.transitions.read':'case.read';
    const input={identity:authorized.identity,key:authorized.key,operation};
    const raw=await deps.readCase(input);
    if(raw?.status!=='OK')return reply(raw?.status==='DENIED'?403:503,{status:raw?.status==='DENIED'?'DENIED':'UNAVAILABLE'});
    const detail=projectCaseResponse(raw,input);
    return reply(200,{status:'OK',page:queue.page,detail});
   }else if(envelope?.operation==='case.read'||envelope?.operation==='case.transitions.read'){
    // Both proof verification and separate operator operation policy precede
    // the case reader's independent source authorization. No caller identity.
    if(typeof deps?.readCase!=='function'||typeof deps?.authorizeCaseOperation!=='function')return reply(503,{status:'UNAVAILABLE'});
    const authorized=await authorizeCaseRequest({enabled,envelope,workloadProof:match[1],
     verifyWorkloadProof:deps.verifyWorkloadProof,verifyOperatorProof:deps.verifyOperatorProof,
     loadCommercialOperators:deps.loadCommercialOperators,reserveOnce:deps.reserveOnce,authorizeCaseOperation:deps.authorizeCaseOperation});
    if(!authorized)return reply(403,{status:'DENIED'});
    result=await deps.readCase(authorized);
    if(result?.status==='OK')result=projectCaseResponse(result,authorized);
   }else result=await receiveCrmQueue({enabled,privacyVerified,deps,envelope,workloadProof:match[1]});
   if(result.status==='OK')return reply(200,result);
   if(result.status==='DENIED')return reply(403,{status:'DENIED'});
   return reply(503,{status:'UNAVAILABLE'});
  }catch{return reply(503,{status:'UNAVAILABLE'});}
 };
}
