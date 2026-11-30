// Single unmounted assembly of existing CRM receiver modules. No new route.
import 'server-only';
import type {App} from 'firebase-admin/app';
import {createCommercialCrmAuthorization} from './commercial-crm-authorization';
import {createCrmTransportStore} from './commercial-crm-transport-store';
import {createCommercialBindingResolver,createCommercialCaseReader,createCommercialOriginalSourcePolicy} from './commercial-crm-binding-resolver';
import {getCommercialJiraConfig} from './commercial-jira-oauth';
import {readCommercialQueue} from './commercial-request-queue';
import {createCrmQueueHttpHandler} from './commercial-crm-queue-http-handler.mjs';

export function createCommercialCrmReceiver({app,enabled,privacyVerified,transportVerified,sourceEvidenceVerified}:{app:App;enabled:boolean;privacyVerified:boolean;transportVerified:boolean;sourceEvidenceVerified:boolean}){
 // The server caller must verify actual privacy, source and storage preconditions.
 // The approved design alone is not a runtime verification.
 if(enabled!==true||privacyVerified!==true||transportVerified!==true||
    process.env.VERCEL!=='1'||process.env.VERCEL_ENV!=='production'||
    process.env.CRM_RECEIVER_AUTH_ENABLED!=='true'||process.env.JIRA_INTEGRATION_ENABLED!=='true'||
    process.env.FIRESTORE_EMULATOR_HOST!==undefined||process.env.FIREBASE_AUTH_EMULATOR_HOST!==undefined||
    app?.options.projectId!=='nixinx-bt'||sourceEvidenceVerified!==true)throw Error('CRM_RECEIVER_UNAVAILABLE');
 const authorizeOriginalSource=createCommercialOriginalSourcePolicy({app,sourceEvidenceVerified});
 const auth=createCommercialCrmAuthorization({enabled,privacyVerified,authorizeOriginalSource});
 const store=createCrmTransportStore({app,approved:transportVerified});
 return async (request:Request)=>{
  const requestAuth=auth.beginRequest();
  const shared={app,getJiraConfig:getCommercialJiraConfig};
  const resolveAuthorizedBinding=createCommercialBindingResolver({...shared,authorizeSource:requestAuth.authorizeQueueSource});
  const readCase=createCommercialCaseReader({...shared,enabled,privacyVerified,authorizeCaseRead:requestAuth.authorizeCaseRead,authorizeTransitionRead:requestAuth.authorizeTransitionRead});
  const handler=createCrmQueueHttpHandler({enabled,privacyVerified,deps:{
   ...requestAuth,...store,getJiraConfig:getCommercialJiraConfig,readQueue:readCommercialQueue,resolveAuthorizedBinding,readCase
  }});
  return handler(request);
 };
}
