import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { createWebhook, enableWebhooks, readWebhooks, removeWebhook, toggleWebhook } from '../lib/engine/webhooks.mjs';

// Incoming webhooks that wake an Agent (#3707 closing slice): the Engine's own webhook routes on one profile (v0.23.0
// hermes_cli/web_routers/ops.py): the platform is switched on, a route added with a secret shown once, toggled and removed.
const make = async () => {
 const fake = await fakeHermes();
 fake.settings.profiles.set('co-test', { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
 return { fake, connection: { address: fake.address, managementAddress: fake.managementAddress, profile: 'co-test', key: fake.settings.key } };
};

test('webhooks are read, the platform turned on, a route created with its secret once, toggled and removed', async () => {
 const { fake, connection } = await make();
 try {
  assert.deepEqual(await readWebhooks(connection), { state: 'found', enabled: false, items: [] });
  assert.equal((await enableWebhooks(connection)).state, 'saved');
  assert.deepEqual(await readWebhooks(connection), { state: 'found', enabled: true, items: [] });
  const made = await createWebhook(connection, { name: 'New-Lead', events: ['form.submitted'], prompt: 'Add the lead to Triage' });
  assert.equal(made.state, 'saved');
  assert.equal(made.item.name, 'new-lead');
  assert.deepEqual(made.item.events, ['form.submitted']);
  assert.equal(made.item.enabled, true);
  assert.equal(made.item.secretSet, true);
  assert.match(made.item.url, /\/webhooks\/new-lead$/);
  assert.match(made.secret, /^whsec_/);
  const read = await readWebhooks(connection);
  assert.equal(read.items.length, 1);
  assert.equal(read.items[0].prompt, 'Add the lead to Triage');
  assert.equal((await toggleWebhook(connection, 'new-lead', false)).state, 'saved');
  assert.equal((await readWebhooks(connection)).items[0].enabled, false);
  assert.equal((await toggleWebhook(connection, 'missing', false)).state, 'unreachable');
  assert.equal((await removeWebhook(connection, 'new-lead')).state, 'saved');
  assert.deepEqual((await readWebhooks(connection)).items, []);
  assert.equal((await removeWebhook(connection, 'new-lead')).state, 'unreachable');
 } finally { await fake.close(); }
});

test('a webhook name and prompt are checked before anything reaches the Engine', async () => {
 const { fake, connection } = await make();
 try {
  assert.equal((await enableWebhooks(connection)).state, 'saved');
  for (const input of [{ name: 'Bad Name', events: [], prompt: 'x' }, { name: 'ok', events: [], prompt: '  ' }]) {
   assert.deepEqual(await createWebhook(connection, input), { state: 'invalid', item: null, secret: null });
  }
  assert.equal(fake.settings.webhooks.size, 0);
  // An Engine that refuses the key is refused, not unreachable.
  const refused = await readWebhooks({ ...connection, key: 'wrong' });
  assert.equal(refused.state, 'refused');
 } finally { await fake.close(); }
});

// #4222: the pinned Engine takes a webhook under a name it has as a replacement, its secret with it (hermes_cli/web_routers/ops.py
// create_webhook), so the system that signs with the old one would be refused and nobody told.
test('a name the Agent has a webhook by is refused before the Engine is asked, and the live one keeps its secret', async () => {
 const { fake, connection } = await make();
 try {
  assert.equal((await enableWebhooks(connection)).state, 'saved');
  const made = await createWebhook(connection, { name: 'new-lead', events: [], prompt: 'Add the lead to Triage' });
  const held = structuredClone([...fake.settings.webhooks.values()]);
  assert.deepEqual(await createWebhook(connection, { name: 'New-Lead', events: [], prompt: 'Something else' }), { state: 'taken', item: null, secret: null });
  assert.equal(made.state, 'saved');
  assert.deepEqual([...fake.settings.webhooks.values()], held);
 } finally { await fake.close(); }
});
