import test from 'node:test';
import assert from 'node:assert/strict';
import {submitInternalNote} from '../lib/commercial-internal-note.mjs';

const input = {issueId:'101', body:'Synthetic call', authorization:'Bearer fixture'};
const note = {id:'33', public:false, body:input.body, author:{accountId:'fixture'}, created:{epochMillis:1234}};

test('writes one internal note and checks the exact Jira receipt', async () => {
 const calls = [];
 const result = await submitInternalNote(input, async (url, options) => {
  calls.push([url, options]);
  return Response.json(note, {status: options.method === 'POST' ? 201 : 200});
 });
 assert.equal(calls.length, 2);
 assert.deepEqual(JSON.parse(calls[0][1].body), {body:input.body, public:false});
 assert.equal(calls[1][0], calls[0][0] + '/33');
 assert.equal(calls[1][1].method, 'GET');
 assert.deepEqual(result, {status:'VERIFIED',issueId:'101',commentId:'33',jiraAuthor:'fixture',createdAt:1234});
});

test('ambiguous create is never retried and contradictory reads never confirm', async () => {
 let writes = 0;
 assert.deepEqual(await submitInternalNote(input, async () => { writes++; throw Error(); }), {status:'REVIEW'});
 assert.equal(writes, 1);
 for (const patch of [{id:'34'}, {public:true}, {body:'other'}, {author:{}}, {created:{}}]) {
  const result = await submitInternalNote(input, async (_, opts) => opts.method === 'POST'
   ? Response.json(note, {status:201}) : Response.json({...note,...patch}));
  assert.equal(result.status, 'REVIEW');
 }
 await assert.rejects(submitInternalNote({...input, issueId:'../101'}, () => assert.fail()), /INVALID_INTERNAL_NOTE/);
});
