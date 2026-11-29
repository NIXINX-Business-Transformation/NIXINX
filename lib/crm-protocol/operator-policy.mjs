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
