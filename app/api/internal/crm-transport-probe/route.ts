// Temporary owner-authorized probe. No public/custom-domain invocation, no Jira/WIF.
import {cert,getApps,initializeApp} from 'firebase-admin/app';
import {getFirestore,Timestamp,FieldPath} from 'firebase-admin/firestore';
import {createHash,randomUUID} from 'node:crypto';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const PROJECT='nixinx-bt';
const SA='firebase-adminsdk-fbsvc@nixinx-bt.iam.gserviceaccount.com';
const COLLECTION='commercial_crm_transport_state';
const UNTIL=Date.parse('2026-12-02T00:00:00Z');
const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'};
const reply=(status:number,body:object)=>new Response(JSON.stringify(body),{status,headers});
function allowed(request:Request,post:boolean){
 const host=process.env.VERCEL_URL;
 return process.env.VERCEL==='1'&&process.env.VERCEL_ENV==='production'&&Date.now()<UNTIL&&
  typeof host==='string'&&/^nixinx-[a-z0-9-]+-nixinx-projects\.vercel\.app$/.test(host)&&
  request.headers.get('host')===host&&new URL(request.url).hostname===host&&
  (!post||(request.headers.get('origin')==='https://'+host&&request.headers.get('x-nx-crm-probe')==='run-once'))&&
  process.env.FIRESTORE_EMULATOR_HOST===undefined&&process.env.FIREBASE_AUTH_EMULATOR_HOST===undefined;
}
export async function GET(request:Request){
 if(!allowed(request,false))return reply(404,{status:'NOT_FOUND'});
 return reply(200,{status:'READY',instruction:'Use the authenticated deployment page to submit the same-origin POST with x-nx-crm-probe: run-once. Do not repeat.'});
}
export async function POST(request:Request){
 if(!allowed(request,true))return reply(404,{status:'NOT_FOUND'});
 const results:Record<string,string>={};
 if(process.env.FIREBASE_PROJECT_ID!==PROJECT||process.env.FIREBASE_CLIENT_EMAIL!==SA||!process.env.FIREBASE_PRIVATE_KEY)
  return reply(503,{status:'BLOCKED',identity:'NOT_VERIFIED'});
 results.identity='PASS';
 const fixtureId='nonce-'+createHash('sha256').update(randomUUID()).digest('hex');
 const expiry=Timestamp.fromMillis(Date.now()-2*86400000);
 try{
  // Same existing production credential as Comercial; named instance avoids conflicts.
  const name='crm-temporary-transport-probe';
  const app=getApps().find(a=>a.name===name)??initializeApp({projectId:PROJECT,credential:cert({
   projectId:PROJECT,clientEmail:SA,privateKey:process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g,'\n')
  })},name);
  if(app.options.projectId!==PROJECT)throw Error('PROJECT');
  const db=getFirestore(app),collection=db.collection(COLLECTION),ref=collection.doc(fixtureId);
  const fixture={version:1,kind:'nonce',expiresAt:expiry};
  const matches=(data:FirebaseFirestore.DocumentData|undefined)=>!!data&&Object.keys(data).length===3&&data.version===1&&data.kind==='nonce'&&data.expiresAt instanceof Timestamp&&data.expiresAt.isEqual(expiry);
  try{
   const reserve=()=>db.runTransaction(async tx=>{const old=await tx.get(ref);if(old.exists)return false;tx.create(ref,fixture);return true;});
   if(await reserve()!==true)throw Error('CREATE');
   results.create='PASS';
   if(await reserve()!==false)throw Error('DUPLICATE');
   results.duplicate='PASS';
   const snap=await ref.get();
   if(!snap.exists||!matches(snap.data()))throw Error('READ');
   results.read='PASS';
   const rows=await collection.where(FieldPath.documentId(),'==',fixtureId).limit(1).get();
   if(rows.size!==1||rows.docs[0].id!==fixtureId||!matches(rows.docs[0].data()))throw Error('QUERY');
   results.query='PASS';
  }catch{results.operation='FAIL';}
  finally{
   // Cleanup even if the create response was ambiguous; delete only our exact
   // synthetic expired record using an update-time precondition.
   try{
    const current=await ref.get();
    if(current.exists){
     if(!matches(current.data())||!current.updateTime)throw Error('CLEANUP_MISMATCH');
     await ref.delete({lastUpdateTime:current.updateTime});
     results.cleanup='PASS';
    }else results.cleanup='ABSENT';
   }catch{results.cleanup='FAIL';}
  }
 }catch{results.operation='FAIL';}
 const pass=['identity','create','duplicate','read','query','cleanup'].every(k=>results[k]==='PASS');
 return reply(pass?200:503,{status:pass?'PASS':'INCOMPLETE',results,...(results.cleanup==='FAIL'?{fixtureId}:{})});
}
