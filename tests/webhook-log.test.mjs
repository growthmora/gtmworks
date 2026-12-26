import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { logWebhookChange } from '../lib/webhook-log.mjs';

// #5335: the line of an act the Engine already carried out on a webhook.
const act = { company: 'c-1', agent: 'a-1', did: 'switched_off', webhook: 'new-lead' };
const database = (...answers) => { const calls = []; return { calls, rpc: async (name, args) => { calls.push([name, args]); return { error: answers.shift() ?? null }; } }; };

test('a line that failed is sent again under the same key, so it is one line', async () => {
 const db = database({ message: 'connection lost' });
 assert.equal(await logWebhookChange(db, act), true);
 const [first, second] = db.calls;
 assert.equal(db.calls.length, 2);
 assert.deepEqual(first, second);
 const { change, ...entry } = first[1];
 assert.deepEqual([first[0], entry], ['log_webhook_change', { c: 'c-1', agent: 'a-1', did: 'switched_off', webhook: 'new-lead' }]);
 assert.match(change, /^[0-9a-f-]{36}$/);
});

test('a line that could not be written is said in the server\'s log and throws nothing', async () => {
 const said = mock.method(console, 'error', () => {});
 try {
  const db = database(...Array(3).fill({ message: 'down' }));
  assert.equal(await logWebhookChange(db, act), false);
  assert.equal(db.calls.length, 3);
  assert.deepEqual(said.mock.calls.map(call => call.arguments), [['Webhook change not logged:', 'c-1', 'a-1', 'switched_off', 'down']]);
 } finally { said.mock.restore(); }
});
