// Server adapter for an already authorized, durably reserved note intent.
// The caller owns consent, reservation, audit and ambiguous-result reconciliation.
const requestRoot = 'https://api.atlassian.com/ex/jira/550cce4c-1445-4d1a-bcdf-91128478241a/rest/servicedeskapi/request/';
const validId = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value);

export async function submitInternalNote({issueId, body, authorization}, send = fetch) {
 if (!validId(issueId) || typeof body !== 'string' || !body.trim() || body.length > 4000 ||
     typeof authorization !== 'string' || !/^Bearer [A-Za-z0-9._~+/=-]+$/.test(authorization)) {
  throw new Error('INVALID_INTERNAL_NOTE');
 }
 const endpoint = requestRoot + issueId + '/comment';
 const options = () => ({
  headers: {Authorization: authorization, Accept: 'application/json', 'Content-Type': 'application/json'},
  cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)
 });
 try {
  const created = await send(endpoint, {...options(), method: 'POST', body: JSON.stringify({body, public: false})});
  if (created.status !== 201) return {status: 'REVIEW'};
  const receipt = await created.json();
  if (!validId(receipt.id) || receipt.public !== false) return {status: 'REVIEW'};
  const readback = await send(endpoint + '/' + receipt.id, {...options(), method: 'GET'});
  if (readback.status !== 200) return {status: 'REVIEW'};
  const note = await readback.json();
  if (note.id !== receipt.id || note.public !== false || note.body !== body ||
      typeof note.author?.accountId !== 'string' || !note.author.accountId.trim() ||
      !Number.isSafeInteger(note.created?.epochMillis) || note.created.epochMillis <= 0) return {status: 'REVIEW'};
  return {status: 'VERIFIED', issueId, commentId: note.id, jiraAuthor: note.author.accountId, createdAt: note.created.epochMillis};
 } catch {
  return {status: 'REVIEW'};
 }
}
