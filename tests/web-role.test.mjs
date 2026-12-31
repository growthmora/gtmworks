import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { webRole } from '../lib/web-role.mjs';
import { webUpgrades } from '../lib/web-upgrades.mjs';
import { screenStreamPath } from '../lib/screen-stream.mjs';
import { boardStreamPath } from '../lib/board-stream.mjs';
import { engineSocket } from '../lib/engine/transport.mjs';
import { checkSettings } from '../lib/settings.mjs';

// #3523: a web process is the owner (the default, the install's one web process) or a page process, a candidate warmed
// beside the owner that serves only pages. A page process holds no state: it opens no Engine socket (the Turns', the
// Screen's, a board's), takes no WebSocket and resumes nothing at its start, so the owner keeps every stateful piece
// for both generations.

test('a web process is the owner unless it is told it is a page process; any other role stops it', () => {
  assert.equal(webRole({}), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: '' }), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: 'owner' }), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: 'page' }), 'page');
  assert.throws(() => webRole({ GTMWORKS_WEB_ROLE: 'Page' }), /GTMWORKS_WEB_ROLE/);
  const production = { NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.com', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', WEBHOOK_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), APP_ORIGIN: 'https://app.example.com' };
  assert.doesNotThrow(() => checkSettings(production));
  assert.doesNotThrow(() => checkSettings({ ...production, GTMWORKS_WEB_ROLE: 'page' }));
  assert.throws(() => checkSettings({ ...production, GTMWORKS_WEB_ROLE: 'worker' }), /GTMWORKS_WEB_ROLE must be owner or page/);
});

test('a page process refuses every upgrade, the Screen\'s and the board\'s included, calls no handler and closes each refused connection', async () => {
  const taken = [];
  const socket = () => { const written = []; const duplex = new Duplex({ read() {}, write(chunk, _encoding, done) { written.push(String(chunk)); done(); } }); return { duplex, written }; };
  const asked = path => new URL(path, 'http://gtmworks');
  const route = webUpgrades({ dev: false, page: true, streams: {
    [screenStreamPath]: () => { taken.push('screen'); },
    [boardStreamPath]: () => { taken.push('board'); },
  }, dashboard: () => { taken.push('dashboard'); }, planBoard: () => { taken.push('plan board'); } });
  for (const path of [`${screenStreamPath}?agent=a`, `${boardStreamPath}?company=c`, '/c/pq-learning/hermes/api/ws', '/c/pq-learning/plan/addon/live?board=b', '/_next/webpack-hmr']) {
    const { duplex, written } = socket();
    assert.equal(route(asked(path), /** @type {any} */ ({}), duplex, Buffer.alloc(0)), true, path);
    // The client may keep its sending side open: the refused connection is still destroyed once the answer is written.
    await new Promise(resolve => setImmediate(resolve));
    assert.match(written.join(''), /^HTTP\/1\.1 421 Misdirected Request\r\n/, path);
    assert.equal(duplex.destroyed, true, path);
  }
  assert.deepEqual(taken, []);
});

test('a page process holds no Engine socket, yet makes a call of one answer as the owner does', () => {
  const connection = { address: 'http://127.0.0.1:9', key: 'engine-key' };
  const before = process.env.GTMWORKS_WEB_ROLE;
  try {
    process.env.GTMWORKS_WEB_ROLE = 'page';
    assert.throws(() => engineSocket(connection, { path: '/api/ws' }), error => error.cause === 'notAllowed' && error.sent === false);
    // One call and its answer (the Screen's state, a Bot's marking) is the request's own work, not the install's state.
    const call = engineSocket(connection, { path: '/api/ws', call: true });
    call.addEventListener('error', () => {});
    call.close();
    delete process.env.GTMWORKS_WEB_ROLE;
    const socket = engineSocket(connection, { path: '/api/ws' });
    socket.addEventListener('error', () => {});
    socket.close();
  } finally {
    if (before === undefined) delete process.env.GTMWORKS_WEB_ROLE; else process.env.GTMWORKS_WEB_ROLE = before;
  }
});

// #3532: a page process holds no Turn, so an Agent's face and its "Working now" row read the open Turns from the owner,
// through the gateway's `/api/` (lib/open-turns-read.mjs), never from the page process's own empty map. The owner here is
// a second Node process holding one Turn as the socket holder keeps it; the gateway is its address.
test('a page process draws an Agent mid-Turn as working, with its start and whose it is, read from the owner (#3532)', async () => {
 const { spawn } = await import('node:child_process');
 const { agentFaceStates } = await import('../lib/agent-face-states.ts');
 const { agentTurns } = await import('../lib/agent-details.mjs');
 const { openTurnsOf } = await import('../lib/open-turns.mjs');
 const { openTurnsRead, openWorkRead, openTurnsAnswer, ownerKey, ownerKeyHeader } = await import('../lib/open-turns-read.mjs');
 const company = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
 const agent = '33333333-3333-4333-8333-333333333333', conversation = '44444444-4444-4444-8444-444444444444';
 // Two Agents whose Team chats no page is on: one's message runs on the Engine, the other's asks a person.
 const running = '99999999-9999-4999-8999-999999999999', asking = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const since = Date.parse('2026-12-15T10:00:00Z');
 const service = 'service-key-of-this-install';
 const owner = spawn(process.execPath, ['--input-type=module', '-e', `
  import { createServer } from 'node:http';
  import { held, teamRun, teamWait } from './lib/open-turns.mjs';
  teamRun(${JSON.stringify(running)},${JSON.stringify(company)},true); teamWait(${JSON.stringify(asking)},${JSON.stringify(company)},true);
  import { openTurnsAnswer, ownerKeyHeader } from './lib/open-turns-read.mjs';
  const hold=()=>{ held.chats.set(${JSON.stringify(conversation)},{turn:{},turnSince:${since},waiting:[],requests:new Map()}); held.of.set(${JSON.stringify(conversation)},{company:${JSON.stringify(company)},agent:${JSON.stringify(agent)}}); };
  hold();
  createServer(async (request,response)=>{
   const url=new URL(request.url,'http://owner');
   if(request.method==='POST'&&url.pathname==='/end') { held.chats.delete(${JSON.stringify(conversation)}); response.end('ended'); return; }
   const {status,body}=await openTurnsAnswer({key:request.headers[ownerKeyHeader]??null,company:url.searchParams.get('company')});
   response.writeHead(status,{'content-type':'application/json'}); response.end(JSON.stringify(body));
  }).listen(0,'127.0.0.1',function(){ console.log(this.address().port); });
 `], { cwd: process.cwd(), env: { PATH: process.env.PATH, SUPABASE_SERVICE_ROLE_KEY: service }, stdio: ['ignore', 'pipe', 'inherit'] });
 const before = { ...process.env }, fetched = globalThis.fetch;
 try {
  const port = await new Promise((resolve, reject) => { owner.stdout.once('data', chunk => resolve(Number(String(chunk).trim()))); owner.once('exit', code => reject(new Error(`the owner stopped: ${code}`))); });
  /** @type {string[]} */
  const asked = [];
  // The gateway on the install network, which keeps `/api/` on the owner: here, the owner process's own address.
  globalThis.fetch = (url, init) => { asked.push(String(url)); return fetched(String(url).replace('http://gateway:8080', `http://127.0.0.1:${port}`), init); };
  Object.assign(process.env, { GTMWORKS_WEB_ROLE: 'page', GTMWORKS_GATEWAY: 'gateway', SUPABASE_SERVICE_ROLE_KEY: service });
  assert.deepEqual(openTurnsOf(company), [], 'the page process\'s own map holds no Turn: what the render read before #3532');

  const database = { rpc: async () => ({ error: null, data: [{ agent, state: 'idle', working: false, waiting: false, failed_at: null, failed_conversation: null, last_work_at: null, created_at: null, woken_at: null }] }) };
  const faces = await agentFaceStates(/** @type {any} */ (database), company, {});
  assert.equal(faces.of(agent).state, 'working', 'the initial render, before any poll, draws the Agent working');
  assert.equal(faces.of(agent).working, true);
  assert.deepEqual(asked, [`http://gateway:8080/api/open-turns?company=${company}`], 'one request to the owner-only route, through the gateway');

  const turns = await openTurnsRead(company);
  assert.deepEqual(turns, [{ conversation, agent, since, team: false }]);
  assert.deepEqual(agentTurns(turns, agent).privateOpen, [conversation]);
  assert.deepEqual(agentTurns(turns, agent).run(false), { startedAt: '2026-12-15T10:00:00.000Z', mine: false }, 'a teammate\'s Turn keeps its start and says it is a teammate\'s');
  assert.deepEqual(agentTurns(turns, agent).run(true), { startedAt: '2026-12-15T10:00:00.000Z', mine: true }, 'the reader\'s own Turn says it is theirs');
  assert.equal(agentTurns(turns, '55555555-5555-4555-8555-555555555555').run(false), undefined, 'another Agent has no open Run');
  assert.deepEqual(await openTurnsRead(other), [], 'another Company reads none');
  // What no page holds a Turn for crosses too: the Agents whose Team chat runs a message or asks now.
  assert.deepEqual(await openWorkRead(company), { turns, waits: [asking], works: [running] });
  const ran = { rpc: async () => ({ error: null, data: [{ agent: running, state: 'idle', working: false, waiting: false, failed_at: null, failed_conversation: null, last_work_at: null, created_at: null, woken_at: null }] }) };
  assert.equal((await agentFaceStates(/** @type {any} */ (ran), company, {})).of(running).state, 'working');

  await fetched(`http://127.0.0.1:${port}/end`, { method: 'POST' });
  assert.deepEqual(await openTurnsRead(company), [], 'the Turn that ended is open no more');
  assert.equal((await agentFaceStates(/** @type {any} */ (database), company, {})).of(agent).state, 'idle');

  // The route answers this install's web processes alone: a browser's request, with no key or another install's, is refused.
  for (const key of [null, '', 'guess', await ownerKey({ SUPABASE_SERVICE_ROLE_KEY: 'another install' })]) {
   const answer = await fetched(`http://127.0.0.1:${port}/api/open-turns?company=${company}`, { headers: key === null ? {} : { [ownerKeyHeader]: /** @type {string} */ (key) } });
   assert.equal(answer.status, 403, String(key));
   assert.deepEqual(await answer.json(), { error: 'Not allowed' });
  }
  assert.equal((await openTurnsAnswer({ key: await ownerKey(), company })).status, 421, 'a page process asked by a wrong route says it is not the owner');
  // An owner that does not answer, or answers malformed, is no Turn, never a crash of the render.
  globalThis.fetch = async () => { throw new Error('down'); };
  const errors = console.error; console.error = () => {};
  try {
   assert.deepEqual(await openTurnsRead(company), []);
   globalThis.fetch = async () => new Response(JSON.stringify({ turns: [{ conversation, agent: 7 }] }), { status: 200 });
   assert.deepEqual(await openTurnsRead(company), []);
   // A hanging owner holds the render for its small budget and no longer (#3755).
   globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted'))); });
   const before = performance.now();
   assert.deepEqual(await openTurnsRead(company), []);
   assert.ok(performance.now() - before < 1000, 'the owner read stops waiting at its budget');
   delete process.env.GTMWORKS_GATEWAY;
   assert.deepEqual(await openTurnsRead(company), [], 'with no gateway named, a page process has no owner to ask');
  } finally { console.error = errors; }
 } finally {
  globalThis.fetch = fetched;
  for (const name of ['GTMWORKS_WEB_ROLE', 'GTMWORKS_GATEWAY', 'SUPABASE_SERVICE_ROLE_KEY']) { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; }
  owner.kill();
 }
});

test('the owner reads its own map, with no request (#3532)', async () => {
 const { openTurnsRead } = await import('../lib/open-turns-read.mjs');
 const { held } = await import('../lib/open-turns.mjs');
 const company = '66666666-6666-4666-8666-666666666666', conversation = '77777777-7777-4777-8777-777777777777', agent = '88888888-8888-4888-8888-888888888888';
 held.chats.set(conversation, { turn: {}, turnSince: 5, waiting: [], requests: new Map() }); held.of.set(conversation, { company, agent, team: true });
 try {
  const fetcher = async () => { throw new Error('the owner asks no one'); };
  assert.deepEqual(await openTurnsRead(company, { env: {}, fetcher: /** @type {any} */ (fetcher) }), [{ conversation, agent, since: 5, team: true }]);
 } finally { held.chats.delete(conversation); held.of.delete(conversation); }
});

test('a page process\'s owner read carries the id of the render it was made for, and no id a client made up (#3591)', async () => {
 const { openTurnsRead, renderOf, renderHeader, ownerKeyHeader } = await import('../lib/open-turns-read.mjs');
 const env = { GTMWORKS_WEB_ROLE: 'page', GTMWORKS_GATEWAY: 'gateway', SUPABASE_SERVICE_ROLE_KEY: 'service-key-of-this-install' };
 /** @type {Record<string,string>[]} */
 const sent = [];
 const fetcher = async (/** @type {string} */ _url, /** @type {{headers:Record<string,string>}} */ init) => { sent.push(init.headers); return new Response(JSON.stringify({ turns: [] }), { status: 200 }); };
 const render = '0123456789abcdef0123456789abcdef';
 await openTurnsRead('11111111-1111-4111-8111-111111111111', { env, fetcher: /** @type {any} */ (fetcher), render: renderOf(new Headers({ 'x-pair-request': render })) });
 assert.equal(sent[0][renderHeader], render, 'the gateway\'s id of the page request rides on the owner read');
 assert.ok(sent[0][ownerKeyHeader], 'beside the install\'s key');
 await openTurnsRead('11111111-1111-4111-8111-111111111111', { env, fetcher: /** @type {any} */ (fetcher) });
 assert.equal(sent[1][renderHeader], undefined, 'a read for no render carries none');
 assert.equal(renderOf({ get: () => 'evil\r\nx: 1' }), null, 'an id not of the gateway\'s form is dropped');
 assert.equal(renderOf(new Headers({ 'x-pair-request': 'not-the-gateway-id' })), null);
 assert.equal(renderOf(new Headers()), null);
 assert.equal(renderOf(null), null);
});
