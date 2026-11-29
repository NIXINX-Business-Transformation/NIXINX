// Server-only internal notification for the public lead intake. No customer email or message is transmitted.
type NotificationStatus='NOT_CONFIGURED'|'RATE_LIMITED'|'ACCEPTED'|'FAILED'|'UNKNOWN';
type Config={LEAD_NOTIFICATIONS_ENABLED?:string;LEAD_NOTIFY_EMAIL?:string;LEAD_NOTIFICATION_DAILY_LIMIT?:string;RESEND_API_KEY?:string;RESEND_FROM_EMAIL?:string};
export async function notifyMarketingLead(id:string,config:Config,reserve:(limit:number)=>Promise<boolean>,send:typeof fetch=fetch):Promise<{status:NotificationStatus;providerId?:string}>{
 const {LEAD_NOTIFICATIONS_ENABLED,LEAD_NOTIFY_EMAIL,LEAD_NOTIFICATION_DAILY_LIMIT,RESEND_API_KEY,RESEND_FROM_EMAIL}=config;
 if(LEAD_NOTIFICATIONS_ENABLED!=='true'||!RESEND_API_KEY||!RESEND_FROM_EMAIL||!LEAD_NOTIFY_EMAIL||!LEAD_NOTIFICATION_DAILY_LIMIT)return {status:'NOT_CONFIGURED'};
 if(!/^[a-zA-Z0-9_-]{16,128}$/.test(id)||!/^sales@nixinx\.com$/i.test(LEAD_NOTIFY_EMAIL)||!/^\d{1,3}$/.test(LEAD_NOTIFICATION_DAILY_LIMIT))return {status:'FAILED'};
 const limit=Number(LEAD_NOTIFICATION_DAILY_LIMIT);
 if(!Number.isInteger(limit)||limit<1||limit>100)return {status:'FAILED'};
 try{
  if(!await reserve(limit))return {status:'RATE_LIMITED'};
  const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'nixinx-lead/'+id},body:JSON.stringify({from:RESEND_FROM_EMAIL,to:[LEAD_NOTIFY_EMAIL],subject:'NIXINX | New business inquiry',text:'A business inquiry has been registered in NIXINX.\nReference: '+id+'\nReview the existing marketing lead through the authorized internal process. No prospect details are included in this email.'}),signal:AbortSignal.timeout(5000)});
  if(!response.ok)return {status:response.status>=500||response.status===409?'UNKNOWN':'FAILED'};
  const data=await response.json() as {id?:unknown};
  return typeof data.id==='string'&&/^[a-f0-9-]{36}$/i.test(data.id)?{status:'ACCEPTED',providerId:data.id}:{status:'UNKNOWN'};
 }catch{return {status:'UNKNOWN'};}
}

type AcknowledgementConfig=Config & {LEAD_ACKNOWLEDGEMENT_ENABLED?:string;TURNSTILE_SECRET_KEY?:string;LEADS_HASH_SECRET?:string};
const confirmationCopy={
 en:{subject:'NIXINX | Inquiry received',text:'Thank you for contacting NIXINX. We have received your inquiry. Our team will review it and contact you if follow-up is needed.'},
 es:{subject:'NIXINX | Solicitud recibida',text:'Gracias por contactar a NIXINX. Hemos recibido tu solicitud. Nuestro equipo la revisará y se pondrá en contacto contigo si es necesario.'},
 fr:{subject:'NIXINX | Demande reçue',text:'Merci de contacter NIXINX. Nous avons reçu votre demande. Notre équipe l’examinera et vous contactera si un suivi est nécessaire.'},
} as const;
export async function acknowledgeMarketingLead(id:string,email:string,locale:string,config:AcknowledgementConfig,botVerified:boolean,reserve:(limit:number)=>Promise<boolean>,send:typeof fetch=fetch):Promise<{status:NotificationStatus;providerId?:string}>{
 const {LEAD_ACKNOWLEDGEMENT_ENABLED,LEAD_NOTIFICATIONS_ENABLED,LEAD_NOTIFICATION_DAILY_LIMIT,RESEND_API_KEY,RESEND_FROM_EMAIL,TURNSTILE_SECRET_KEY,LEADS_HASH_SECRET}=config;
 if(LEAD_ACKNOWLEDGEMENT_ENABLED!=='true'||LEAD_NOTIFICATIONS_ENABLED!=='true'||!RESEND_API_KEY||!RESEND_FROM_EMAIL||!TURNSTILE_SECRET_KEY||!LEADS_HASH_SECRET||!botVerified||!LEAD_NOTIFICATION_DAILY_LIMIT)return {status:'NOT_CONFIGURED'};
 if(!/^[a-zA-Z0-9_-]{16,128}$/.test(id)||email.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)||!Object.hasOwn(confirmationCopy,locale)||!/^\d{1,3}$/.test(LEAD_NOTIFICATION_DAILY_LIMIT))return {status:'FAILED'};
 const limit=Number(LEAD_NOTIFICATION_DAILY_LIMIT);
 if(!Number.isInteger(limit)||limit<1||limit>100)return {status:'FAILED'};
 try{
  if(!await reserve(limit))return {status:'RATE_LIMITED'};
  const copy=confirmationCopy[locale as keyof typeof confirmationCopy];
  const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'nixinx-lead-ack/'+id},body:JSON.stringify({from:RESEND_FROM_EMAIL,to:[email],subject:copy.subject,text:copy.text}),signal:AbortSignal.timeout(5000)});
  if(!response.ok)return {status:response.status>=500||response.status===409?'UNKNOWN':'FAILED'};
  const data=await response.json() as {id?:unknown};
  return typeof data.id==='string'&&/^[a-f0-9-]{36}$/i.test(data.id)?{status:'ACCEPTED',providerId:data.id}:{status:'UNKNOWN'};
 }catch{return {status:'UNKNOWN'};}
}
