import type {createCommercialCrmAuthorization} from './commercial-crm-authorization';
import type {createCrmTransportStore} from './commercial-crm-transport-store';
import type {createCommercialBindingResolver,createCommercialCaseReader,createCommercialPilotTransitionWriter,PilotTransitionIntent} from './commercial-crm-binding-resolver';
import type {getCommercialJiraConfig} from './commercial-jira-oauth';
import type {readCommercialQueue} from './commercial-request-queue';
type Deps=ReturnType<ReturnType<typeof createCommercialCrmAuthorization>['beginRequest']>&ReturnType<typeof createCrmTransportStore>&{
 getJiraConfig:typeof getCommercialJiraConfig;
 readQueue:typeof readCommercialQueue;
 resolveAuthorizedBinding:ReturnType<typeof createCommercialBindingResolver>;
 readCase:ReturnType<typeof createCommercialCaseReader>;
 authorizeTransitionWrite?:(intent:PilotTransitionIntent)=>Promise<boolean>;
 executeTransition?:ReturnType<typeof createCommercialPilotTransitionWriter>;
};
export function createCrmQueueHttpHandler(options:{enabled:boolean;privacyVerified:boolean;deps:Deps;pilotWorkspaceKey?:string}):(request:Request)=>Promise<Response>;
