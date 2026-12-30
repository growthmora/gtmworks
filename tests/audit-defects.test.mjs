import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { i18n } from '../lib/i18n.mjs';
import { pageAlert, pageAlerts } from '../lib/page-alert.mjs';
import { clientErrorResponse, senderLimiter, waitResponse } from '../lib/diagnostics.mjs';
import { cappedBody, cappedForm } from '../lib/request-body.mjs';

// #778 (spec #760): junk requests cannot silence the error log or fill memory, and the alert shows only the product's words.

test('one sender at the limit does not stop another sender\'s client-error line, and a ceiling holds above them all', async () => {
 let now = 0; const allowed = senderLimiter({ perSender: 3, ceiling: 5, windowMs: 1000, clock: () => now });
 assert.deepEqual([1, 2, 3, 4].map(() => allowed('noisy')), [true, true, true, false]);
 assert.equal(allowed('person'), true, 'another sender still gets through');
 assert.equal(allowed('third'), true);
 assert.equal(allowed('fourth'), false, 'the ceiling holds over every sender together');
 now = 1500; assert.equal(allowed('noisy'), true, 'a new minute starts every count again');
 const lines = [];
 const send = sender => clientErrorResponse(new Request('http://localhost/api/client-errors', { method: 'POST', body: JSON.stringify({ source: 'page', message: 'x' }) }), { sender, write: line => lines.push(line), allowed: senderLimiter({ perSender: 1, ceiling: 10 }) });
 const shared = senderLimiter({ perSender: 1, ceiling: 10 });
 const post = sender => clientErrorResponse(new Request('http://localhost/api/client-errors', { method: 'POST', body: JSON.stringify({ source: 'page', message: 'x' }) }), { sender, write: line => lines.push(line), allowed: shared });
 assert.equal((await send('a')).status, 204);
 assert.deepEqual([(await post('junk')).status, (await post('junk')).status, (await post('real')).status], [204, 429, 204]);
 assert.equal(lines.length, 3);
});

test('a body over the limit is refused before it is read, whether it says its length or not', async () => {
 let pulled = 0;
 const stream = () => new ReadableStream({ pull(controller) { pulled++; controller.enqueue(new Uint8Array(1024)); if (pulled > 100) controller.close(); } });
 const declared = new Request('http://localhost/x', { method: 'POST', body: 'x'.repeat(10), headers: { 'content-length': '999999' } });
 assert.equal(await cappedBody(declared, 8000), null, 'a declared length over the limit is refused');
 assert.equal(declared.bodyUsed, false, 'and its body is never read');
 pulled = 0;
 assert.equal(await cappedBody(new Request('http://localhost/x', { method: 'POST', body: stream(), duplex: 'half' }), 8000), null);
 assert.ok(pulled <= 10, `reading stops at the limit (${pulled} chunks read)`);
 assert.equal(new TextDecoder().decode(await cappedBody(new Request('http://localhost/x', { method: 'POST', body: 'small' }), 8000)), 'small');
 const form = new FormData(); form.set('code', 'abc');
 assert.equal((await cappedForm(new Request('http://localhost/x', { method: 'POST', body: form }), 16000)).get('code'), 'abc');
 assert.equal(await cappedForm(new Request('http://localhost/x', { method: 'POST', body: form, headers: { 'content-length': '20000' } }), 16000), null);
 assert.equal((await clientErrorResponse(new Request('http://localhost/api/client-errors', { method: 'POST', body: 'x'.repeat(9000) }), { sender: 'a', write: () => {} })).status, 413);
});

test('every route that needs no sign-in reads its body only through the size check, one added later included', async () => {
 const { routePermissions } = await import('../lib/route-permissions.mjs');
 // Reached with no person's session: anyone, a link's or a grant's secret, or an Engine's key (lib/route-permissions.mjs).
 const open = new Set(['public', 'setupCode', 'ownerLink', 'inviteLink', 'passwordLink', 'runGrant', 'companyKey', 'outsideAssistant']);
 const reads = /\b(?:request|req)\.(?:formData|text|json|arrayBuffer|blob|bytes)\(/;
 const routes = Object.entries(routePermissions).filter(([, methods]) => Object.entries(methods).some(([method, level]) => open.has(level) && !['GET', 'HEAD', 'OPTIONS'].includes(method))).map(([file]) => file);
 assert.ok(routes.includes('app/first-run/submit/route.ts') && routes.includes('app/api/client-errors/route.ts') && routes.includes('app/api/waits/route.ts'));
 for (const file of routes) {
  const source = readFileSync(file, 'utf8');
  // The route and each module of `lib/` it takes its answer from.
  const modules = [...source.matchAll(/from '@\/(lib\/[^']+)'/g)].map(([, path]) => [path, `${path}.ts`, `${path}.tsx`].find(name => existsSync(name) && statSync(name).isFile()));
  for (const name of [file, ...modules]) assert.doesNotMatch(readFileSync(name, 'utf8').replace(/^\s*(?:\/\/|\*).*$/gm, ''), reads, `${name}, for ${file}`);
 }
 const flood = await waitResponse(new Request('http://localhost/api/waits', { method: 'POST', body: new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(1024)); } }), duplex: 'half' }), { sender: 'a', write: () => {} });
 assert.equal(flood.status, 413, 'a report of a wait that never ends is refused at its limit');
});

test('the alert shows only the product\'s own messages', () => {
 const en = i18n('en').t;
 assert.equal(pageAlert('changeSaved', en), 'Change saved.');
 for (const key of pageAlerts) assert.ok(pageAlert(key, en) && pageAlert(key, en) !== key, key);
 assert.equal(pageAlert('Your account is locked. Send your password to the address below', en), undefined, 'a crafted text shows nothing');
 assert.equal(pageAlert('settingsInviteSent', en), undefined, 'nor does another catalogue key');
 assert.equal(pageAlert(undefined, en), undefined);
 assert.equal(pageAlert(['changeSaved'], en), undefined);
});

test('every action that comes back to a Company page names its alert by a key the page shows', () => {
 const actions = readdirSync('app', { recursive: true }).map(file => `app/${file}`).filter(file => /\.tsx?$/.test(file) && /^'use server'/.test(readFileSync(file, 'utf8')));
 assert.ok(actions.length >= 5, actions.join());
 for (const file of actions) {
  const source = readFileSync(file, 'utf8');
  assert.doesNotMatch(source, /message=\$\{encodeURIComponent/, file);
  for (const [, key] of source.matchAll(/[?&]message=([A-Za-z]+)/g)) assert.ok(pageAlerts.includes(key), `${file}: ${key}`);
 }
});

test('the threat model names every service-role client in the code, and none that is gone', () => {
 const files = ['app', 'lib', 'worker'].flatMap(dir => readdirSync(dir, { recursive: true }).map(file => `${dir}/${file}`)).filter(file => /\.(ts|tsx|mjs)$/.test(file) && !/\.d\.mts$/.test(file));
 const clients = files.filter(file => /createClient\([^)]*SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SERVICE_ROLE_KEY[\s\S]{0,200}createClient\(/.test(readFileSync(file, 'utf8')));
 const model = readFileSync('docs/threat-model.md', 'utf8');
 const bullet = model.slice(model.indexOf('- **The service role.**'), model.indexOf('Elevated functions are granted'));
 for (const file of clients) assert.ok(bullet.includes(`\`${file}\``), `${file} makes a service-role client and is not in the threat model`);
 for (const [, named] of bullet.matchAll(/`((?:app|lib|worker)\/[^`]+)`/g)) assert.ok(existsSync(named), `${named} is named but gone`);
 for (const [, named] of bullet.matchAll(/`((?:app|lib|worker)\/[^`]+)`/g)) assert.ok(clients.includes(named) || /\b(setupAdmin|serviceDb)\(/.test(readFileSync(named, 'utf8')), `${named} is named but holds no service-role client`);
});

// #779: a Routine's time zone is checked when it is saved, and none saved can throw when its next time is worked out.
test('a Routine with a time zone the server does not know is refused when saved, and an old one does not throw', async () => {
 const { routineZone } = await import('../lib/agent-routines.mjs');
 assert.equal(routineZone('Africa/Cairo'), 'Africa/Cairo');
 assert.equal(routineZone(undefined), null);
 assert.equal(routineZone(''), null);
 assert.equal(routineZone('Mars/Phobos'), false);
 assert.equal(routineZone('Not a zone'), false);
 const { changeAgentRoutine } = await import('../lib/agent-routines.mjs');
 const answer = await changeAgentRoutine({ rpc: () => { throw new Error('the database is not asked'); } }, {company: '10000000-0000-4000-8000-000000000001',agent: '10000000-0000-4000-8000-000000000002',action: 'create',prompt: 'Send me the cost per lead',schedule: '0 9 * * *',timezone: 'Mars/Phobos'});
 assert.deepEqual(answer, { state: 'zoneUnknown' });
 const { whenOf } = await import('../lib/routine-schedule.mjs');
 const t = i18n('en').t;
 assert.doesNotThrow(() => whenOf(t, 'en', '2030-01-15T09:00:00Z', 'Mars/Phobos', new Date('2030-01-15T08:00:00Z')));
 assert.notEqual(i18n().t('routineZoneUnknown'), 'routineZoneUnknown');
});


// #803: an anonymous diagnostics sender is keyed by an address the caller cannot choose. The web server writes each
// request's own connection address (scripts/web-server.mjs); a forwarding header is believed only from the gateway.
test('a forwarding header names the sender only when the gateway sent it; otherwise the connection does', async () => {
 const { clientAddress, markPeer, PEER_HEADER } = await import('../lib/client-address.mjs');
 const forged = new Headers({ 'x-forwarded-for': '203.0.113.7, 198.51.100.1', 'x-real-ip': '203.0.113.7' });
 assert.equal(clientAddress({ peer: '172.19.0.4', headers: forged, gateway: ['172.18.0.6'] }), '172.19.0.4', 'a direct caller\'s header is ignored');
 assert.equal(clientAddress({ peer: '::ffff:172.18.0.6', headers: new Headers({ 'x-real-ip': '10.0.0.9', 'x-forwarded-for': '10.0.0.9' }), gateway: ['172.18.0.6'] }), '10.0.0.9', 'the gateway names its visitor');
 assert.equal(clientAddress({ peer: '172.18.0.6', headers: new Headers(), gateway: ['172.18.0.6'] }), '172.18.0.6', 'no header: the connection');
 assert.equal(clientAddress({ peer: '172.19.0.4', headers: new Headers(), gateway: [] }), '172.19.0.4');
 assert.equal(clientAddress({ peer: '', headers: forged, gateway: [] }), 'unknown', 'no connection address: one shared key, never a header');
 // The web server overwrites whatever a client sent under the peer header with the connection's own address.
 const request = { headers: { [PEER_HEADER]: '203.0.113.7', 'x-forwarded-for': '203.0.113.7' }, socket: { remoteAddress: '::ffff:172.19.0.4' } };
 markPeer(request);
 assert.equal(request.headers[PEER_HEADER], '172.19.0.4');
 // It names an address, so a request passed on to an Engine's dashboard leaves it behind (#869).
 const { isAddressHeader } = await import('../lib/app-origin.mjs');
 assert.equal(isAddressHeader(PEER_HEADER), true);
});

test('thirty forged forwarding addresses from one direct caller share one allowance, and another sender still gets through', async () => {
 const { senderAddress, PEER_HEADER } = await import('../lib/client-address.mjs');
 const allowed = senderLimiter({ perSender: 20, ceiling: 300 });
 const lookup = async () => ['172.18.0.6'];
 const post = async headers => clientErrorResponse(new Request('http://localhost/api/client-errors', { method: 'POST', headers, body: JSON.stringify({ source: 'page', message: 'x' }) }),
  { sender: `address:${await senderAddress(new Headers(headers), { gateway: 'gateway', lookup })}`, write: () => {}, allowed });
 const statuses = [];
 for (let i = 0; i < 30; i++) statuses.push((await post({ [PEER_HEADER]: '172.19.0.4', 'x-forwarded-for': `203.0.113.${i + 1}`, 'x-real-ip': `203.0.113.${i + 1}` })).status);
 assert.deepEqual(statuses, [...Array(20).fill(204), ...Array(10).fill(429)]);
 assert.equal((await post({ [PEER_HEADER]: '172.18.0.6', 'x-real-ip': '10.0.0.9', 'x-forwarded-for': '10.0.0.9' })).status, 204, 'a visitor through the gateway keeps its own allowance');
 assert.equal((await post({ [PEER_HEADER]: '172.18.0.6', 'x-real-ip': '10.0.0.10', 'x-forwarded-for': '10.0.0.10' })).status, 204, 'and so does a second visitor');
 // With no gateway configured (a dev server), nobody's header is believed.
 assert.equal(await senderAddress(new Headers({ [PEER_HEADER]: '127.0.0.1', 'x-real-ip': '10.0.0.9' }), { gateway: '', lookup }), '127.0.0.1');
});
