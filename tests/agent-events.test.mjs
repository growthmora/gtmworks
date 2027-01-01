import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { eventIdentity, giveWebhook } from './fake-hermes-webhooks.mjs';
import { agentEventIn, eventLimits, largestEvent } from '../lib/agent-events.mjs';
import { surfaceCapabilities } from '../lib/engine/handle/surfaces.mjs';

// The public door for an outside system's event (#4203, ADR 0078), against the Hermes wire fake, whose webhook listener
// checks signatures as the pinned Engine does. The pinned Engine itself is scripts/check-install-agent-event.mjs's.
const stamp = (seconds = 0) => String(Math.floor(Date.now() / 1000) + seconds);
const mac = (secret, words, as) => createHmac('sha256', secret).update(words).digest(as);
const v2 = (secret, body, { id = 'e1', at = stamp() } = {}) => ({ 'x-webhook-timestamp': at, 'x-request-id': id, 'x-webhook-signature-v2': mac(secret, `${at}.${body}`, 'hex') });
const said = (name = 'Mona') => JSON.stringify({ type: 'lead.new', name });

const companies = ['10000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002'];
/** Two Companies, each with an Agent on an Engine of its own and a webhook called `lead`. */
async function install(work) {
 const rows = new Map(), engines = new Map(), logged = [], sides = [], held = new Map();
 for (const company of companies) {
  const fake = await fakeHermes(), agent = randomUUID(), profile = `ag-${agent.replaceAll('-', '')}`;
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  rows.set(agent, { company_id: company, profile });
  engines.set(company, { on: name => { const at = { address: fake.address, managementAddress: fake.managementAddress, webhookAddress: fake.webhookAddress, key: fake.settings.key, profile: name }; return { ...surfaceCapabilities(at), plugin: { pauses: async () => ({ state: 'found', standing: held.get(company) ?? [], said: [] }) } }; } });
  sides.push({ company, fake, agent, profile, hook: giveWebhook(fake.settings, profile, 'lead') });
 }
 const db = { from: () => ({ select: () => ({ eq: (_, id) => ({ maybeSingle: async () => ({ data: rows.get(id) ?? null, error: null }) }) }) }),
  rpc: async (name, asked) => { logged.push([name, asked]); return { error: null }; } };
 const door = (agent, { name = 'lead', body = said(), headers = {}, sender = 'a', allowed = eventLimits(), ...rest } = {}) =>
  agentEventIn(new Request(`http://gtmworks.test/api/agent-events/${agent}/${name}`, { method: 'POST', body, headers }), { agent, name, sender, db, allowed, engine: async company => engines.get(company) ?? null, ...rest });
 try { return await work({ one: sides[0], two: sides[1], door, logged, engines, db, held }); } finally { await Promise.all(sides.map(side => side.fake.close())); }
}
const answer = async response => [response.status, await response.text()];

test('a signed event reaches its own Agent as it came, starts one Run however often it is sent, and is one line in the log', () => install(async ({ one, two, door, logged }) => {
 const body = ' {"type":"lead.new",  "name":"Žofie"}\n';
 const headers = { ...v2(one.hook.secret, body), cookie: 'sb-token=x', authorization: 'Bearer person', 'x-forwarded-for': '1.2.3.4', 'x-hermes-session-key': 'other', 'x-github-delivery': 'forged' };
 assert.deepEqual(await answer(await door(one.agent, { body, headers })), [202, '{"status":"accepted"}']);
 const [got] = one.fake.settings.webhookRequests;
 assert.equal(got.body, body);
 assert.equal(got.path, `/p/${one.profile}/webhooks/${one.profile}-lead`);
 for (const name of ['cookie', 'authorization', 'x-forwarded-for', 'x-hermes-session-key', 'x-github-delivery']) assert.equal(got.headers[name], undefined, name);
 assert.deepEqual(await answer(await door(one.agent, { body, headers })), [200, '{"status":"duplicate"}']);
 assert.equal(one.fake.settings.events.length, 1);
 assert.deepEqual(logged, [['record_agent_event', { c: companies[0], agent: one.agent, webhook: 'lead', routine: false }]]);
 assert.equal(two.fake.settings.webhookRequests.length, 0, 'the other Company\'s Engine heard nothing');
}));

test('Svix, Standard Webhooks and GitHub signatures go on, each with its own headers alone', () => install(async ({ one, door }) => {
 const { secret } = one.hook, body = said(), at = stamp();
 const sets = {
  svix: { 'svix-id': 's1', 'svix-timestamp': at, 'svix-signature': `v1,${mac(secret, `s1.${at}.${body}`, 'base64')}` },
  webhook: { 'webhook-id': 'w1', 'webhook-timestamp': at, 'webhook-signature': `v1,${mac(secret, `w1.${at}.${body}`, 'base64')}`, 'x-gitlab-event': 'Push Hook' },
  github: { 'x-hub-signature-256': `sha256=${mac(secret, body, 'hex')}`, 'x-github-delivery': 'g1', 'x-github-event': 'push' },
 };
 for (const [name, headers] of Object.entries(sets)) assert.equal((await door(one.agent, { body, headers })).status, 202, name);
 assert.deepEqual(one.fake.settings.events.map(event => [event.id, event.event]), [['s1', 'lead.new'], ['w1', 'Push Hook'], [eventIdentity(sets.github, body), 'push']]);
 // A caught Svix event sent again under another scheme's id is still the same event.
 assert.equal((await door(one.agent, { body, headers: { ...sets.svix, 'x-github-delivery': 'new', 'x-request-id': 'new', 'webhook-id': 'new' } })).status, 200);
 // Nor is a caught V2 or GitHub one under another id of its own scheme: neither signs that id, so Hermes goes by what they sign.
 const signed = v2(secret, said('Omar'), { at });
 assert.equal((await door(one.agent, { body: said('Omar'), headers: signed })).status, 202);
 assert.equal((await door(one.agent, { body: said('Omar'), headers: { ...signed, 'x-request-id': 'new' } })).status, 200);
 assert.equal((await door(one.agent, { body, headers: { ...sets.github, 'x-github-delivery': 'new' } })).status, 200);
}));

test('a webhook that hands its events to a Routine takes one as any other, and the log says it was passed on', () => install(async ({ one, door, logged }) => {
 // Made by Hermes's own command, with a field the Agent's page does not know.
 const { secret } = giveWebhook(one.fake.settings, one.profile, 'payment', { cron_job: 'job-1' });
 assert.deepEqual(await answer(await door(one.agent, { name: 'payment', headers: v2(secret, said()) })), [202, '{"status":"accepted"}']);
 assert.equal(one.fake.settings.webhookCopies.get(`${one.profile}-payment`).cron_job, 'job-1');
 assert.deepEqual(logged, [['record_agent_event', { c: companies[0], agent: one.agent, webhook: 'payment', routine: true }]]);
}));

// #5330: a webhook made from the chat waits for its Routine's next run with the events that came beside it.
test('an event Hermes answers `queued` is taken, and the log says it was handed to a Routine', () => install(async ({ one, door, logged }) => {
 const { secret } = giveWebhook(one.fake.settings, one.profile, 'payment', { cron_job: 'job-1', batch: { window_seconds: 5 } });
 for (const id of ['e1', 'e2', 'e3']) assert.deepEqual(await answer(await door(one.agent, { name: 'payment', body: said(id), headers: v2(secret, said(id), { id }) })), [202, '{"status":"accepted"}']);
 assert.equal(one.fake.settings.events.length, 3);
 assert.deepEqual(logged, Array.from({ length: 3 }, () => ['record_agent_event', { c: companies[0], agent: one.agent, webhook: 'payment', routine: true }]));
}));

test('every refusal is one answer, and starts nothing', () => install(async ({ one, two, door, logged }) => {
 const { secret } = one.hook, body = said(), good = v2(secret, body);
 giveWebhook(one.fake.settings, one.profile, 'off', { enabled: false, secret });
 const refusals = {
  'no signature': [one.agent, { headers: {} }],
  'a wrong signature': [one.agent, { headers: v2('other', body) }],
  'an old timestamp': [one.agent, { headers: v2(secret, body, { at: stamp(-400) }) }],
  'another body': [one.agent, { headers: good, body: said('Someone else') }],
  'an unknown webhook': [one.agent, { name: 'nope', headers: good }],
  'a webhook switched off': [one.agent, { name: 'off', headers: good }],
  'an unknown Agent': [randomUUID(), { headers: good }],
  'another Company\'s Agent': [two.agent, { headers: good }],
  'a name that is a path': [one.agent, { name: '../../../v1/runs', headers: good }],
  'an Agent that is a path': ['../default', { headers: good }],
 };
 const refused = [401, '{"error":"refused"}'];
 for (const [why, [agent, asked]] of Object.entries(refusals)) assert.deepEqual(await answer(await door(agent, asked)), refused, why);
 // Hermes answers a parked profile as one it does not serve.
 one.fake.settings.parkedProfiles = new Set([one.profile]);
 assert.deepEqual(await answer(await door(one.agent, { headers: good })), refused, 'a paused Agent');
 assert.equal(one.fake.settings.events.length + two.fake.settings.events.length, 0);
 assert.deepEqual(logged, []);
}));

test('a signature with no timestamp, but GitHub\'s, and an event with no id are refused before the Engine is asked', () => install(async ({ one, door }) => {
 const { secret } = one.hook, body = said(), hex = mac(secret, body, 'hex'), at = stamp();
 const { 'x-request-id': _id, ...noId } = v2(secret, body), { 'x-webhook-timestamp': _at, ...noTime } = v2(secret, body);
 const sets = [
  { 'x-webhook-signature': hex, 'x-request-id': '1' }, { 'linear-signature': hex, 'x-request-id': '1' }, { 'x-gitlab-token': secret, 'x-request-id': '1' },
  noId, noTime, { ...noTime, 'x-webhook-signature': hex }, { 'x-hub-signature-256': `sha256=${hex}` },
  { 'svix-timestamp': at, 'svix-signature': 'v1,x', 'x-request-id': '1' }, { ...v2(secret, body), 'x-request-id': 'x'.repeat(201) },
 ];
 for (const headers of sets) assert.equal((await door(one.agent, { headers })).status, 401, Object.keys(headers).join());
 assert.deepEqual(one.fake.settings.webhookRequests, []);
}));

test('a body over the limit, too many from one sender and too many for one webhook never reach the Engine', () => install(async ({ one, door }) => {
 const { secret } = one.hook, body = 'x'.repeat(largestEvent + 1);
 assert.equal((await door(one.agent, { body, headers: v2(secret, body) })).status, 413);
 assert.deepEqual(one.fake.settings.webhookRequests, []);
 const allowed = eventLimits({ perSender: 2, perWebhook: 3, clock: () => 0 });
 const from = async (sender, name = 'lead', words = said(randomUUID())) => (await door(one.agent, { name, sender, allowed, body: words, headers: v2(secret, words) })).status;
 assert.deepEqual([await from('a'), await from('a'), await from('a')], [202, 202, 429], 'one sender');
 assert.deepEqual([await from('b'), await from('b', 'other'), await from('c')], [202, 401, 429], 'one webhook, whoever sends');
 assert.equal((await door(one.agent, { sender: 'a', allowed })).headers.get('retry-after'), '60');
}));

test('an Engine that did not take the event is answered 503, and the event sent again starts its Run', () => install(async ({ one, door, engines, db, logged }) => {
 const { settings } = one.fake, headers = v2(one.hook.secret, said());
 const again = async why => { const response = await door(one.agent, { headers }); assert.deepEqual([response.status, response.headers.get('retry-after')], [503, '60'], why); };
 await one.fake.stop(); await again('stopped'); await one.fake.start();
 for (const status of [500, 503]) { settings.webhookAnswer = [status, { error: 'Admission unavailable; retry this delivery' }]; await again(`${status}`); }
 settings.webhookAnswer = [429, { error: 'Rate limit exceeded' }];
 assert.equal((await door(one.agent, { headers })).status, 429);
 settings.webhookAnswer = null;
 const held = engines.get(companies[0]); engines.delete(companies[0]); await again('no Engine yet'); engines.set(companies[0], held);
 assert.equal((await door(one.agent, { headers, db: { ...db, from: () => { throw new Error('down'); } } })).status, 503, 'the database is down');
 assert.deepEqual(logged, []);
 assert.equal((await door(one.agent, { headers })).status, 202);
 // Taken, with its answer lost: the sender's next try is a repeat to the Engine, and the Run it started still gets its line.
 const lost = v2(one.hook.secret, said(), { id: 'lost' });
 settings.webhookAnswer = [500, {}]; assert.equal((await door(one.agent, { headers: lost })).status, 503); settings.webhookAnswer = null;
 settings.events.push({ profile: one.profile, route: one.hook.name, id: eventIdentity(lost, said()) });
 assert.equal((await door(one.agent, { headers: lost })).status, 202);
 assert.equal((await door(one.agent, { headers: lost })).status, 200);
 assert.equal(logged.length, 2);
}));

test('what an event says, its signature and the secret are in no log, a failed log line included', () => install(async ({ one, door, db }) => {
 const lines = [], kept = { log: console.log, error: console.error, warn: console.warn };
 for (const name of Object.keys(kept)) console[name] = (...words) => lines.push(words.map(String).join(' '));
 const headers = v2(one.hook.secret, said('MARK-BODY'));
 try {
  assert.equal((await door(one.agent, { body: said('MARK-BODY'), headers, db: { ...db, rpc: async () => ({ error: { message: 'no' } }) } })).status, 202, 'the Run has started');
  await door(one.agent, { body: said('MARK-BODY'), headers: { ...headers, 'x-webhook-signature-v2': 'MARK-SIGN' } });
  await one.fake.stop(); await door(one.agent, { body: said('MARK-BODY'), headers }); await one.fake.start();
 } finally { Object.assign(console, kept); }
 assert.ok(lines.some(line => line.includes('its Activity log line was not written')));
 for (const mark of ['MARK', one.hook.secret, headers['x-webhook-signature-v2']]) assert.ok(!lines.join('\n').includes(mark), mark);
}));

test('the route takes a POST and nothing else', async () => {
 const source = await import('node:fs').then(fs => fs.readFileSync(new URL('../app/api/agent-events/[agent]/[webhook]/route.ts', import.meta.url), 'utf8'));
 assert.deepEqual([...source.matchAll(/export (?:async )?function (\w+)/g)].map(match => match[1]), ['POST']);
});

test('a paused Agent\'s event is answered as not taken, and starts its Run when its sender sends it again after the lift (#5938)', () => install(async ({ one, two, door, logged, held }) => {
 const body = said(), sent = side => door(side.agent, { body, headers: v2(side.hook.secret, body) });
 for (const [scope, person] of [['team', 'p1'], ['team', null], [one.profile, 'p1']]) {
  held.set(companies[0], [{ id: 'x', scope, person, reason: '', at: 1 }]);
  const refused = await sent(one);
  assert.equal(refused.status, 503); assert.ok(Number(refused.headers.get('retry-after')) > 0);
 }
 assert.deepEqual([one.fake.settings.webhookRequests.length, logged.length], [0, 0], 'the Engine, which would lose it, never hears of it');
 assert.equal((await sent(two)).status, 202, 'another Company\'s goes on');
 held.set(companies[0], [{ id: 'x', scope: two.profile, person: 'p1', reason: '', at: 1 }]);
 assert.equal((await sent(one)).status, 202, 'as does an Agent\'s while another is paused');
}));
