import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { giveWebhook } from './fake-hermes-webhooks.mjs';
import { createWebhook, readWebhooks, removeWebhook, toggleWebhook } from '../lib/engine/webhooks.mjs';

// Incoming webhooks that wake an Agent (#3707 closing slice, #4203): the Engine's own webhook routes on one profile (v0.23.0
// hermes_cli/web_routers/ops.py) make one with a secret shown once, toggle and remove it, and gtmworks's plugin copies
// each change to the Engine's listener.
const make = async () => {
 const fake = await fakeHermes();
 const on = profile => {
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  return { address: fake.address, managementAddress: fake.managementAddress, profile, key: fake.settings.key };
 };
 return { fake, on };
};
const main = `co-${'1'.repeat(32)}`, other = `ag-${'2'.repeat(32)}`;

test('a webhook is made with its secret once, toggled and removed, and the listener follows each change', async () => {
 const { fake, on } = await make();
 const connection = on(main), listener = () => fake.settings.webhookCopies.get(`${main}-new-lead`);
 try {
  assert.deepEqual(await readWebhooks(connection), { state: 'found', items: [] });
  const made = await createWebhook(connection, { name: 'New-Lead', events: ['form.submitted'], prompt: 'Read the lead' });
  assert.equal(made.state, 'saved');
  assert.deepEqual(made.item, { name: 'new-lead', description: 'Webhook: new-lead', events: ['form.submitted'], deliver: 'log', prompt: 'Read the lead', enabled: true, secretSet: true, power: 'read', routine: null, filters: null, skills: [] });
  assert.equal(listener().secret, made.secret);
  assert.deepEqual((await readWebhooks(connection)).items, [made.item], 'read with no secret');
  assert.equal((await toggleWebhook(connection, 'new-lead', false)).state, 'saved');
  assert.equal(listener().enabled, false);
  assert.equal((await readWebhooks(connection)).items[0].enabled, false);
  assert.equal((await toggleWebhook(connection, 'missing', false)).state, 'gone');
  assert.equal((await removeWebhook(connection, 'new-lead')).state, 'saved');
  assert.equal(listener(), undefined);
  assert.equal((await removeWebhook(connection, 'new-lead')).state, 'saved');
 } finally { await fake.close(); }
});

// #5330: what the main Agent made from the chat is read with it; one with no power recorded only reads and answers.
test('a webhook is read with its power, its Routine, its filters and its Skills', async () => {
 const { fake, on } = await make();
 const connection = on(main), filters = [{ field: 'payload.city', equals: 'القاهرة' }];
 try {
  giveWebhook(fake.settings, main, 'payment', { power: 'full', routine: { id: 'r1', name: 'Sales record', own: false, to_team_chat: true }, filters, skills: ['invoices'] });
  giveWebhook(fake.settings, main, 'gone', { power: 'more', routine: { id: 'r2', name: null, own: false, to_team_chat: false } });
  const { items } = await readWebhooks(connection);
  const told = items.map(({ power, routine, filters, skills }) => ({ power, routine, filters, skills }));
  assert.deepEqual(told, [{ power: 'full', routine: { name: 'Sales record', own: false, toTeamChat: true }, filters, skills: ['invoices'] },
   { power: 'read', routine: { name: null, own: false, toTeamChat: false }, filters: null, skills: [] }]);
 } finally { await fake.close(); }
});

test('two Agents each have a webhook of the same name', async () => {
 const { fake, on } = await make();
 const one = on(main), two = on(other);
 try {
  for (const connection of [one, two]) assert.equal((await createWebhook(connection, { name: 'lead', events: [], prompt: 'x' })).state, 'saved');
  assert.equal((await removeWebhook(one, 'lead')).state, 'saved');
  assert.deepEqual((await readWebhooks(one)).items, []);
  assert.equal((await readWebhooks(two)).items.length, 1);
 } finally { await fake.close(); }
});

test('a change the plugin did not take is not called saved', async () => {
 const { fake, on } = await make();
 const connection = on(main);
 try {
  assert.equal((await createWebhook(connection, { name: 'lead', events: [], prompt: 'x' })).state, 'saved');
  fake.settings.bundledPlugin = false;
  assert.notEqual((await toggleWebhook(connection, 'lead', false)).state, 'saved');
  assert.notEqual((await removeWebhook(connection, 'lead')).state, 'saved');
  assert.equal(fake.settings.webhookCopies.size, 1, 'still on the listener');
  fake.settings.bundledPlugin = true;
  await removeWebhook(connection, 'lead');
  assert.equal(fake.settings.webhookCopies.size, 0, 'the next try takes it out');
  fake.settings.bundledPlugin = false;
  assert.deepEqual({ ...await createWebhook(connection, { name: 'next', events: [], prompt: 'x' }), state: '' }, { state: '', item: null, secret: null });
 } finally { await fake.close(); }
});

test('a webhook name and prompt are checked before anything reaches the Engine', async () => {
 const { fake, on } = await make();
 const connection = on(main);
 try {
  for (const input of [{ name: 'Bad Name', events: [], prompt: 'x' }, { name: 'ok', events: [], prompt: '  ' }]) {
   assert.deepEqual(await createWebhook(connection, input), { state: 'invalid', item: null, secret: null });
  }
  assert.equal(fake.settings.webhooks.size, 0);
  // An Engine that refuses the key is refused, not unreachable.
  assert.equal((await readWebhooks({ ...connection, key: 'wrong' })).state, 'refused');
 } finally { await fake.close(); }
});

// #4222: the pinned Engine takes a webhook under a name it has as a replacement, its secret with it (hermes_cli/web_routers/ops.py
// create_webhook), so the system that signs with the old one would be refused and nobody told.
test('a name the Agent has a webhook by is refused before the Engine is asked, and the live one keeps its secret', async () => {
 const { fake, on } = await make();
 const connection = on(main);
 try {
  const made = await createWebhook(connection, { name: 'new-lead', events: [], prompt: 'Add the lead to Triage' });
  const held = structuredClone([...fake.settings.webhooks.values()]);
  assert.deepEqual(await createWebhook(connection, { name: 'New-Lead', events: [], prompt: 'Something else' }), { state: 'taken', item: null, secret: null });
  assert.equal(made.state, 'saved');
  assert.deepEqual([...fake.settings.webhooks.values()], held);
 } finally { await fake.close(); }
});

// #5090: the Engine answers 404 for a webhook it does not hold, and for an Agent's profile it does not.
test('a webhook already gone is deleted, and one switched is gone, while an Agent the Engine lost is neither', async () => {
 const { fake, on } = await make();
 const connection = on(main);
 try {
  await createWebhook(connection, { name: 'lead', events: [], prompt: 'x' });
  fake.settings.webhooks.delete(`${main}-lead`);
  assert.equal((await toggleWebhook(connection, 'lead', false)).state, 'gone');
  assert.equal((await removeWebhook(connection, 'lead')).state, 'saved');
  assert.equal(fake.settings.webhookCopies.size, 0, 'its copy leaves the listener');
  fake.settings.profiles.delete(main);
  assert.equal((await toggleWebhook(connection, 'lead', false)).state, 'unreachable');
  assert.equal((await removeWebhook(connection, 'lead')).state, 'unreachable');
 } finally { await fake.close(); }
});

// #5335: what the Activity log says a person did is what the Engine did for them, which the state alone does not tell.
test('an answer says whether the Engine did the act: not for one already gone, and still for one whose listener was not reached', async () => {
 const { fake, on } = await make();
 const connection = on(main);
 try {
  assert.equal((await createWebhook(connection, { name: 'lead', events: [], prompt: 'x' })).kept, true);
  assert.equal((await createWebhook(connection, { name: 'lead', events: [], prompt: 'x' })).kept, undefined, 'a name in use');
  fake.settings.webhookSecretUnsaid = true;
  assert.deepEqual(await createWebhook(connection, { name: 'unsaid', events: [], prompt: 'x' }), { state: 'failed', item: null, secret: null, kept: true }, 'made, with no secret in the answer');
  assert.equal((await toggleWebhook(connection, 'lead', false)).kept, true);
  assert.equal((await toggleWebhook(connection, 'missing', false)).kept, false);
  // The Engine deletes it, and the read of the listener after it fails: the person is told it failed, and deletes it again.
  fake.settings.webhookReadFails = true;
  assert.deepEqual(await removeWebhook(connection, 'lead'), { state: 'unreachable', kept: true });
  fake.settings.webhookReadFails = false;
  assert.deepEqual(await removeWebhook(connection, 'lead'), { state: 'saved', kept: false }, 'one act, said once');
 } finally { await fake.close(); }
});
