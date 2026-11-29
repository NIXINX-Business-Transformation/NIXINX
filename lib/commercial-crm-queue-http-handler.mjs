// Unmounted HTTP boundary for the existing Comercial receiver. No route imports it.
import {QUEUE_ENDPOINT} from './crm-protocol/commercial-queue-protocol.mjs';
import {receiveCrmQueue} from './commercial-crm-queue-receiver.mjs';
const MAX=24576;
const authPattern=/^Bearer ([A-Za-z0-9._~+\/=-]{1,16384})$/;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function envelopeOf(request){
 const length=request.headers.get('content-length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX))throw Error('INVALID_BODY');
 if(!request.body)throw Error('INVALID_BODY');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,raw='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX){await reader.cancel();throw Error('INVALID_BODY');}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();
  if(length!==null&&Number(length)!==bytes)throw Error('INVALID_BODY');
  return JSON.parse(raw);
 }finally{reader.releaseLock();}
}
export function createCrmQueueHttpHandler({enabled,privacyVerified,deps}={}){
 return async request=>{
  if(enabled!==true||privacyVerified!==true)return reply(503,{status:'UNAVAILABLE'});
  if(request.method!=='POST'||request.url!==QUEUE_ENDPOINT)return reply(404,{status:'UNAVAILABLE'});
  if(request.headers.has('origin')||request.headers.has('content-encoding')||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(400,{status:'INVALID_REQUEST'});
  const match=authPattern.exec(request.headers.get('authorization')??'');
  if(!match)return reply(403,{status:'DENIED'});
  let envelope;
  try{envelope=await envelopeOf(request);}catch{return reply(400,{status:'INVALID_REQUEST'});}
  try{
   const result=await receiveCrmQueue({enabled,privacyVerified,deps,envelope,workloadProof:match[1]});
   if(result.status==='OK')return reply(200,result);
   if(result.status==='DENIED')return reply(403,{status:'DENIED'});
   return reply(503,{status:'UNAVAILABLE'});
  }catch{return reply(503,{status:'UNAVAILABLE'});}
 };
}
