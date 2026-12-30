import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { appsWithin, dropEngine, engineCalled, forgetKept, keepRead, keptHeld, keptKey, keptOfSection, keptRead, measuredRead, partOf, profileRead, keptTest, keptTestRead } from '../lib/settings-part-kept.mjs';
import { settingsPartReadLine } from '../lib/diagnostics.mjs';

// The web process's last good read of a Settings part (#2477, ADR 0030 point 4): kept per Company, reader and the Agents
// the reader sees; dropped by a save written to the Company's Engine; never kept from a read that was not good.
beforeEach(() => forgetKept());
const company = '0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90';
const base = { company, engine: 'http://engine-a:8642', person: 'person-a', role: 'owner', seen: [{ agent: 'a1', profile: 'ag-1' }], part: 'models' };
const engine = 'http://engine-a:8642';

test('a good read is kept for the reader, the Role and the Agents they see, and for nobody else', () => {
  const key = keptKey(base);
  assert.equal(keepRead(key, { data: { models: [1] }, readAt: 10, engine, profiles: 19, good: true, company, person: 'person-a', section: 'models' }), true);
  assert.deepEqual(keptRead(key), { data: { models: [1] }, readAt: 10, engine, profiles: 19, company, person: 'person-a', section: 'models' });
  assert.equal(keptRead(keptKey({ ...base, person: 'person-b' })), null, 'another reader');
  assert.equal(keptRead(keptKey({ ...base, role: 'member' })), null, 'another Role');
  assert.equal(keptRead(keptKey({ ...base, engine: 'http://engine-c:8642' })), null, 'another Engine of the Company');
  assert.equal(keptRead(keptKey({ ...base, seen: [...base.seen, { agent: 'a2', profile: 'ag-2' }] })), null, 'another view of the Agents');
  assert.equal(keptRead(keptKey({ ...base, part: 'keys' })), null, 'another part');
  assert.equal(keptKey({ ...base, seen: [{ agent: 'b', profile: 'ag-b' }, { agent: 'a', profile: 'ag-a' }] }), keptKey({ ...base, seen: [{ agent: 'a', profile: 'ag-a' }, { agent: 'b', profile: 'ag-b' }] }), 'the order of the Agents is no other view');
});

test('a read that was not good, or whose Engine is unknown, is not kept', () => {
  const key = keptKey(base);
  assert.equal(keepRead(key, { data: 1, readAt: 10, engine, profiles: 1, good: false }), false);
  assert.equal(keepRead(key, { data: 1, readAt: 10, engine: '', profiles: 1, good: true }), false);
  assert.equal(keptRead(key), null);
});

test('a read whose Engine answered its own failure shape, or a refusal, is not kept', () => {
  const key = keptKey(base);
  for (const state of ['failed', 'unreachable']) assert.equal(keepRead(key, { data: { state, agents: null }, readAt: 10, engine, profiles: 1, good: true }), false, state);
  assert.equal(keepRead(key, { data: { state: 'found' }, readAt: 10, engine, profiles: 1, good: true }), true);
});

test('a write to the Engine drops what is kept for it, and a read that began before the write ended is not kept after it', () => {
  const key = keptKey(base); const other = keptKey({ ...base, company: 'b'.repeat(8) });
  keepRead(key, { data: 1, readAt: 10, engine, profiles: 1, good: true });
  keepRead(other, { data: 2, readAt: 10, engine: 'http://engine-b:8642', profiles: 1, good: true });
  engineCalled({ address: engine }, { listener: 'management', method: 'PUT', path: '/api/config?profile=x', status: 200 });
  assert.equal(keptRead(key), null, 'the written Engine\'s reads are dropped');
  assert.notEqual(keptRead(other), null, 'another Company\'s Engine is not');
  assert.equal(keepRead(key, { data: 3, readAt: Date.now() - 50, engine, profiles: 1, good: true }), false, 'a read that began before the save');
  dropEngine(engine, 100);
  assert.equal(keepRead(key, { data: 4, readAt: 101, engine, profiles: 1, good: true }), true, 'a read that began after it');
});

test('a read never drops what it reads: GETs, the apps\' tests, reveals, and the Run API\'s calls drop nothing', () => {
  const key = keptKey(base);
  keepRead(key, { data: 1, readAt: 10, engine, profiles: 1, good: true });
  for (const call of [{ listener: 'management', method: 'GET', path: '/api/config' }, { listener: 'management', method: 'POST', path: '/api/mcp/servers/x/test' },
    { listener: 'management', method: 'POST', path: '/api/env/reveal' }, { listener: 'management', method: 'POST', path: '/api/plugins/gtmworks/reads?profile=default' }, { listener: 'management', method: 'POST', path: '/api/auth/ws-ticket' },
    { listener: 'api', method: 'POST', path: '/v1/runs' }]) engineCalled({ address: engine }, { ...call, status: 200 });
  assert.notEqual(keptRead(key), null);
});

test('a measured read counts the profiles it opened and is not good when an Engine call did not answer', async () => {
  const good = await measuredRead(async () => { profileRead('ag-1'); profileRead('ag-2'); profileRead('ag-1'); engineCalled({ address: engine }, { listener: 'management', path: '/api/config', status: 200 }); return 'ok'; });
  assert.deepEqual(good, { value: 'ok', profiles: 2, good: true });
  for (const status of [0, 502, 403, 429]) {
    const bad = await measuredRead(async () => { await Promise.resolve(); engineCalled({ address: engine }, { listener: 'management', path: '/api/config', status }); return 'x'; });
    assert.equal(bad.good, false, `status ${status}`);
  }
  assert.equal((await measuredRead(async () => 1)).profiles, 0);
});

test('the oldest read goes when the memory is full', () => {
  for (let one = 0; one < 405; one++) keepRead(keptKey({ ...base, agent: String(one) }), { data: one, readAt: 1, engine, profiles: 0, good: true });
  assert.equal(keptRead(keptKey({ ...base, agent: '0' })), null);
  assert.notEqual(keptRead(keptKey({ ...base, agent: '404' })), null);
});

test('the settings_part_read line names the part, its time, the profiles read and the source, and nothing else', () => {
  const line = JSON.parse(settingsPartReadLine({ company: company.toUpperCase(), part: 'models', ms: 412.6, profiles: 19, source: 'engine', body: 'secret' }, { now: new Date('2026-12-10T08:00:00Z') }));
  assert.deepEqual(line, { event: 'settings_part_read', at: '2026-12-10T08:00:00.000Z', company, part: 'models', ms: 413, profiles: 19, source: 'engine' });
  assert.equal(JSON.parse(settingsPartReadLine({ company, part: 'a b', ms: 3, source: 'kept' })).part, null);
  assert.equal(JSON.parse(settingsPartReadLine({ company, part: 'keys', ms: 3, source: 'kept' })).source, 'kept');
  assert.equal(JSON.parse(settingsPartReadLine({ company, part: 'keys', ms: 3, source: 'other' })).source, 'engine');
  // #3216: an Engine read says what it spent on the Engine's answers, whole numbers only; a kept read says nothing of it.
  const spent = { engineMs: 380.4, asked: 40, joined: 3, landed: 52, body: 'secret' };
  assert.deepEqual(JSON.parse(settingsPartReadLine({ company, part: 'models', ms: 412.6, profiles: 19, source: 'engine', engine: spent }, { now: new Date('2026-12-13T08:00:00Z') })),
    { event: 'settings_part_read', at: '2026-12-13T08:00:00.000Z', company, part: 'models', ms: 413, profiles: 19, source: 'engine', engineMs: 380, joinMs: 0, callsMs: 0, queueMs: 0, asked: 40, joined: 3, landed: 52, calls: 0, dropped: 0, lost: 0 });
  // #3266: and its own calls to the Engine, the slowest by its route alone (no profile, no query) with its time, and the
  // batches a write in another request dropped, so a slow part's line names the call it waited on.
  // A keys read of 21 s named a slowest call of 0 ms: the line also says how long the read waited before the part's own work
  // began, on another read's call alone, on its own calls and behind the Company's other key reads, the route that landed last
  // and how many the Engine gave no answer for.
  const traced = { ...spent, joinMs: 120.2, callsMs: 900.6, queueMs: 7, lost: 2, calls: 21, dropped: 1, slowest: '/api/plugins/gtmworks/reads', slowestMs: 14103.7, last: '/api/model/options', lastMs: 378.8 };
  assert.deepEqual(JSON.parse(settingsPartReadLine({ company, part: 'keys', ms: 21980, profiles: 1, source: 'engine', engine: traced, authMs: 44.4 }, { now: new Date('2026-12-13T08:00:00Z') })),
    { event: 'settings_part_read', at: '2026-12-13T08:00:00.000Z', company, part: 'keys', ms: 21980, profiles: 1, source: 'engine', authMs: 44, engineMs: 380, joinMs: 120, callsMs: 901, queueMs: 7, asked: 40, joined: 3, landed: 52, calls: 21, dropped: 1, lost: 2, slowest: '/api/plugins/gtmworks/reads', slowestMs: 14104, last: '/api/model/options', lastMs: 379 });
  assert.equal(JSON.parse(settingsPartReadLine({ company, part: 'keys', ms: 1, source: 'engine', engine: { ...traced, slowest: '/api/env?profile=ag-1 x' } })).slowest, null, 'a route that is not a bare path is not written');
  assert.deepEqual(Object.keys(JSON.parse(settingsPartReadLine({ company, part: 'keys', ms: 3, source: 'kept', engine: spent }))).sort(), ['at', 'company', 'event', 'ms', 'part', 'profiles', 'source']);
});

// The writes of the day's work change nothing a Settings part shows: each message an Owner sent dropped every part kept for
// the Company and every batch in flight. A write of an Agent, its settings, keys, apps, Skills, Routines or memory still does,
// a board's own route to an Agent's About among them, and so does any route no list names.
test('a message, a Task, a file or a spoken reply drops nothing kept; a write of what Settings shows drops it all', () => {
  const kept = () => keptRead(keptKey(base)) !== null;
  const keep = () => keepRead(keptKey(base), { data: { a: 1 }, readAt: Date.now() + 1000, engine, profiles: 1, good: true });
  const call = (method, path) => engineCalled({ address: engine }, { listener: 'management', method, path, status: 200 });
  const board = '/api/plugins/kanban', plugin = '/api/plugins/gtmworks';
  for (const [method, path] of [['POST', `${plugin}/owner-sessions?profile=co-1`], ['DELETE', `${plugin}/owner-sessions?profile=co-1&session_id=s`], ['POST', `${plugin}/session-marks`], ['POST', `${plugin}/session-words`], ['POST', `${plugin}/session-search`], ['POST', `${plugin}/session-searches`], ['POST', `${plugin}/turn-stops`],
    ['POST', `${plugin}/plan-grants?profile=co-1`], ['POST', `${plugin}/card-edits?profile=default`], ['POST', `${plugin}/prompt-refreshes?profile=default`], ['POST', `${board}/tasks?board=x`], ['PATCH', `${board}/tasks/t_1`],
    ['POST', `${board}/links`], ['DELETE', `${board}/boards/x?delete=true`], ['POST', '/api/files/upload-stream'], ['DELETE', '/api/files'], ['POST', '/api/audio/speak?profile=co-1']]) {
    forgetKept(); keep(); call(method, path);
    assert.equal(kept(), true, `${method} ${path}`);
  }
  for (const [method, path] of [['PUT', '/api/config?profile=ag-1'], ['PUT', '/api/env?profile=ag-1'], ['PUT', '/api/profiles/ag-1/model'], ['POST', '/api/cron/jobs?profile=ag-1'], ['PUT', '/api/skills/toggle?profile=ag-1'],
    ['DELETE', '/api/mcp/servers/notion?profile=ag-1'], ['PUT', '/api/learning/node?profile=ag-1'], ['PATCH', `${board}/profiles/ag-1`], ['PUT', `${board}/orchestration`], ['POST', `${plugin}/agent-names?profile=default`], ['POST', '/api/filesystem'], ['POST', '/api/new-route']]) {
    forgetKept(); keep(); call(method, path);
    assert.equal(kept(), false, `${method} ${path}`);
  }
});

test('a Routine told what to look at, or to look no more, drops what is kept; reading what an App offers does not (#4279)', () => {
  for (const [act, left] of [['kinds', true], ['fields', true], ['on', false], ['off', false]]) {
    forgetKept(); keepRead(keptKey(base), { data: { a: 1 }, readAt: Date.now() + 1000, engine, profiles: 1, good: true });
    engineCalled({ address: engine }, { listener: 'api', method: 'POST', path: `/gtmworks/routine-looks/${act}`, status: 200 });
    assert.equal(keptRead(keptKey(base)) !== null, left, act);
  }
  // What a Routine starts after is on its row too (#5426).
  for (const act of ['on', 'off']) {
    forgetKept(); keepRead(keptKey(base), { data: { a: 1 }, readAt: Date.now() + 1000, engine, profiles: 1, good: true });
    engineCalled({ address: engine }, { listener: 'api', method: 'POST', path: `/gtmworks/routine-after/${act}`, status: 200 });
    assert.equal(keptRead(keptKey(base)), null, act);
  }
});

// The page draws with what was kept (#2477): the server asks for a reader's reads of one section, by what each is of.
test('a page is given the reads kept for its reader and its section, by what each is of, and for nobody else', () => {
  const view = { company, engine, person: 'person-a', role: 'owner', seen: base.seen };
  const keep = (part, section, extra = {}, who = {}) => keepRead(keptKey({ ...base, ...who, part, ...extra }), { data: { part }, readAt: 7, engine, profiles: 3, good: true, company, person: who.person ?? 'person-a', section });
  keep('models', 'models'); keep('keys', 'models'); keep('about', 'agents', { agent: 'a1' }); keep('abouts', 'agents');
  keep('models', 'models', {}, { person: 'person-b' }); keep('usage', 'usage', { days: 30 });
  assert.equal(keptHeld({ company, person: 'person-a', section: 'models' }), true);
  assert.equal(keptHeld({ company, person: 'person-a', section: 'routines' }), false, 'nothing kept for a section: nothing more is read');
  assert.equal(keptHeld({ company, person: 'person-c', section: 'models' }), false);
  assert.deepEqual(Object.keys(keptOfSection({ ...view, section: 'models' })).sort(), [partOf({ part: 'keys' }), partOf({ part: 'models' })].sort());
  assert.deepEqual(keptOfSection({ ...view, section: 'models' })[partOf({ part: 'models' })], { data: { part: 'models' }, readAt: 7, profiles: 3 });
  assert.deepEqual(Object.keys(keptOfSection({ ...view, section: 'agents' })).sort(), [partOf({ part: 'about', agent: 'a1' }), partOf({ part: 'abouts' })].sort());
  assert.deepEqual(keptOfSection({ ...view, role: 'viewer', section: 'models' }), {}, 'another Role is given nothing');
  assert.deepEqual(keptOfSection({ ...view, seen: [{ agent: 'a2', profile: 'ag-2' }], section: 'models' }), {}, 'nor a reader whose view of the Agents changed');
  assert.deepEqual(keptOfSection({ ...view, engine: 'http://engine-b:8642', section: 'models' }), {}, 'nor an Engine the Company no longer has');
  dropEngine(engine);
  assert.deepEqual(keptOfSection({ ...view, section: 'models' }), {}, 'a save to the Engine drops them');
  assert.equal(keptHeld({ company, person: 'person-a', section: 'models' }), false);
});

test('the store is one thing for every bundle of the process, held on globalThis', async () => {
  keepRead(keptKey(base), { data: 1, readAt: 10, engine, profiles: 1, good: true });
  const again = await import('../lib/settings-part-kept.mjs?another-copy');
  assert.notEqual(again.keptRead(keptKey(base)), null, 'a second copy of the module sees what the first kept');
});

// The Company's apps list (#2498) is kept as a part of its own, in no section a page is drawn with (one language, ADR 0070).
test('the Company\'s apps are kept for the reader and the Agents they see, and are dropped by a write to the Engine', () => {
  const apps = { ...base, part: 'apps' };
  const keep = (key, who = 'person-a') => keepRead(key, { data: { apps: [1] }, readAt: 10, engine, profiles: 19, good: true, company, person: who, section: 'companyApps' });
  assert.equal(keep(keptKey(apps)), true);
  assert.deepEqual(keptRead(keptKey(apps)).data, { apps: [1] });
  assert.equal(keptRead(keptKey({ ...apps, person: 'person-b' })), null, 'another reader');
  assert.equal(keptRead(keptKey({ ...apps, role: 'member' })), null, 'another Role: the Owner\'s list carries what a Member\'s does not');
  assert.equal(keptRead(keptKey({ ...apps, seen: [] })), null, 'a reader who sees fewer Agents is given no list kept for one who sees more');
  assert.equal(keptRead(keptKey({ ...apps, seen: [{ agent: 'a9', profile: 'ag-9' }] })), null, 'nor another view of them');
  assert.equal(keptRead(keptKey({ ...base, part: 'models' })), null, 'the apps are no other part');
  assert.equal(partOf({ part: 'models' }), 'models|||0');
  assert.equal(partOf({ part: 'apps' }), 'apps|||0');
  // No Settings section draws it: a page asks for its own section's reads and is given none of it.
  assert.deepEqual(keptOfSection({ company, engine, person: 'person-a', role: 'owner', seen: base.seen, section: 'models' }), {});
  assert.equal(keptHeld({ company, person: 'person-a', section: 'models' }), false);
  // A list the Engine did not give is never kept; a write to the Engine drops it.
  assert.equal(keepRead(keptKey({ ...apps, person: 'person-c' }), { data: { apps: null }, readAt: 10, engine, profiles: 1, good: false }), false);
  engineCalled({ address: engine }, { listener: 'management', method: 'POST', path: '/api/mcp/servers/canva', status: 200 });
  assert.equal(keptRead(keptKey(apps)), null);
});

test('the settings_part_read line names the apps read like any part', () => {
  const line = JSON.parse(settingsPartReadLine({ company, part: 'apps', ms: 17400.4, profiles: 19, source: 'engine' }, { now: new Date('2026-12-11T08:00:00Z') }));
  assert.deepEqual(line, { event: 'settings_part_read', at: '2026-12-11T08:00:00.000Z', company, part: 'apps', ms: 17400, profiles: 19, source: 'engine' });
  assert.equal(JSON.parse(settingsPartReadLine({ company, part: 'apps', ms: 4, profiles: 19, source: 'kept' })).source, 'kept');
});

test('a list of apps is within a view only when every Agent it names is one the view holds (#2498)', () => {
  const seen = [{ agent: 'a1' }, { agent: 'a2' }];
  assert.equal(appsWithin([{ agents: [{ id: 'a1' }, { id: 'a2' }] }, { agents: [{ id: 'a1' }] }], seen), true);
  assert.equal(appsWithin([{ agents: [{ id: 'a1' }, { id: 'a3' }] }], seen), false, 'an Agent the view does not hold');
  assert.equal(appsWithin([{ agents: [{ id: 'a1' }] }], [{ agent: 'a2' }]), false, 'a narrower view than the list read');
  assert.equal(appsWithin([], seen), true, 'a list that names no Agent holds none');
  assert.equal(appsWithin(null, seen), false);
  assert.equal(appsWithin([{ agents: [{ id: 'a1' }] }], null), false);
});

// #3216: one table says which section each part is drawn in, asked by the route (who may read it, what it is kept under) and
// by the browser (a part of the drawn section with no kept read asks the Engine at once): every part the route reads has one.
test('every part the settings-parts route reads has its section in the one table, and no other name has one', async () => {
  const { partSections, sectionOfPart } = await import('../lib/settings-part-sections.mjs');
  const route = await import('node:fs/promises').then(fs => fs.readFile(new URL('../app/api/settings-parts/route.ts', import.meta.url), 'utf8'));
  const table = route.slice(route.indexOf('const parts:Record'), route.indexOf('\n};', route.indexOf('const parts:Record')));
  const names = [...table.matchAll(/^ ([a-zA-Z]+):\{/gm)].map(match => match[1]);
  assert.ok(names.length >= 20, `the route's parts are read (${names.length})`);
  assert.deepEqual(names.slice().sort(), Object.keys(partSections).sort());
  assert.equal(sectionOfPart('keys'), 'models');
  assert.equal(sectionOfPart('constructor'), null);
  assert.equal(sectionOfPart(null), null);
});

test('a test that begins in the very millisecond a write ended is kept, and one a write overtook is not (#4455)', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  forgetKept(); dropEngine(engine);
  assert.equal(await keptTest(engine, 'p|canva', async () => 'attention', { keep: () => true }), 'attention');
  assert.equal(keptTestRead(engine, 'p|canva'), 'attention', 'it began after the write, by order and not by the clock');
  /** @type {(answer: string) => void} */
  let answer = () => {};
  dropEngine(engine);
  const overtaken = keptTest(engine, 'p|canva', () => new Promise(resolve => { answer = resolve; }), { keep: () => true });
  dropEngine(engine);
  t.mock.timers.setTime(2_000_000); answer('attention');
  assert.equal(await overtaken, 'attention');
  assert.equal(keptTestRead(engine, 'p|canva'), null);
  forgetKept();
});
