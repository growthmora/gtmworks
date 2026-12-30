import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companyLooks, noLooks } from '../lib/agent-looks.ts';

const answering = answer => ({ from: () => ({ select: () => ({ eq: async () => answer }) }) });

test('a read of the looks that failed draws every face plain and says why in the server log; one that answered logs nothing', async t => {
 const log = t.mock.method(console, 'error', () => {});
 assert.equal(await companyLooks(answering({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }), 'co-1'), noLooks);
 assert.deepEqual(log.mock.calls.map(call => call.arguments), [['Agent looks not read:', 'co-1', '57014', 'canceling statement due to statement timeout']]);
 assert.deepEqual(await companyLooks(answering({ data: [], error: null }), 'co-1'), { agents: {}, removed: {}, kept: {} });
 assert.equal(await companyLooks(answering({ data: null, error: null }), undefined), noLooks);
 assert.equal(log.mock.callCount(), 1);
});
