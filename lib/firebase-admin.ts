import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
export function getLeadApp() {
  const projectId=process.env.FIREBASE_PROJECT_ID;
  const clientEmail=process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey=process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g,'\n');
  if(!projectId || !clientEmail || !privateKey || !process.env.LEADS_HASH_SECRET) return null;
  const app=getApps().find(a=>a.name==='[DEFAULT]')??initializeApp({credential:cert({projectId,clientEmail,privateKey}),projectId});
  return app.options.projectId===projectId?app:null;
}
export function getLeadDb(){
 const app=getLeadApp();
 return app?getFirestore(app):null;
}
