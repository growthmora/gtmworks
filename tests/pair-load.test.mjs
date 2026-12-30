import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { containerRow, cpuIn, databaseBetween, loadIn, loopIn, runnerReader, slowRequests, startSampler } from '../scripts/pair-load.mjs';
import { eventLoopAnswer, eventLoopSince } from '../lib/event-loop-read.mjs';
import { ownerKey } from '../lib/open-turns-read.mjs';
import { parseGatewayLog } from '../scripts/pair-routing.mjs';

// #3755: the pair proof samples where the time goes beside each slow answer (scripts/pair-load.mjs): each container's CPU,
// the runner's own Chromium and Node, A's event loop and the probe thread's, so a wait over the limit is laid beside the
// work that ran with it.

test('a container\'s CPU over a window is the share of one CPU it used there, its busiest second and its most memory', () => {
  // [at ms, cumulative CPU ms, MiB]: idle, then a second at 1.5 CPUs, then half a CPU.
  const rows = [[0, 100, 200], [1000, 150, 210], [2000, 1650, 400], [3000, 2150, 300]];
  assert.deepEqual(cpuIn(rows, { from: 1000, to: 3000 }), { share: 1, most: 1.5, memory: 400 });
  assert.deepEqual(cpuIn(rows, { from: 0, to: 1000 }), { share: 0.05, most: 0.05, memory: 210 });
  // Nothing sampled in a window says nothing, never a zero.
  assert.deepEqual(cpuIn(rows, { from: 5000, to: 6000 }), { share: null, most: null, memory: null });
  // A container restarted under its name starts its counter again: what it used since, never a negative share.
  assert.deepEqual(cpuIn([[0, 5000, null], [1000, 300, null]], { from: 0, to: 1000 }), { share: 0.3, most: 0.3, memory: null });
  assert.deepEqual(containerRow({ cpu_stats: { cpu_usage: { total_usage: 2_500_000_000 } }, memory_stats: { usage: 3 * 1048576 } }), { cpu: 2500, memory: 3 });
  assert.equal(containerRow({}), null);
});

test('a loop\'s reads over a window: each read covers the interval it reports, its most delay kept and how busy it was weighted by time', () => {
  // [at, interval, max, p99, mean, busy]
  const rows = [[1000, 1000, 20, 15, 11, 0.1], [2000, 1000, 900, 700, 80, 0.9], [4000, 2000, 1800, 1500, 300, 1]];
  assert.deepEqual(loopIn(rows, { from: 1500, to: 2500 }), { reads: 2, most: 1800, p99: 1500, busy: 0.97 });
  // The late read answered at 4000 covers 2000 to 4000, so a window inside it sees its delay.
  assert.deepEqual(loopIn(rows, { from: 2500, to: 3000 }), { reads: 1, most: 1800, p99: 1500, busy: 1 });
  assert.deepEqual(loopIn([], { from: 0, to: 1 }), { reads: 0, most: null, p99: null, busy: null });
});

test('everything sampled over a window, busiest CPU first, the runner apart from the install, and each loop', () => {
  const load = { containers: { web: [[0, 0, 100], [1000, 900, 100]], db: [[0, 0, 50], [1000, 200, 50]] }, runner: { chromium: [[0, 0, null], [1000, 1200, null]] },
    loops: { A: [[1000, 1000, 640, 600, 90, 0.95]] }, probes: [[1000, 1000, 12, 11, 10, 0.2]] };
  const found = loadIn(load, { from: 0, to: 1000 });
  assert.deepEqual(found.cpu.map(one => [one.name, one.share]), [['runner chromium', 1.2], ['web', 0.9], ['db', 0.2]]);
  assert.deepEqual(found.loops.A, { reads: 1, most: 640, p99: 600, busy: 0.95 });
  assert.deepEqual(found.probes, { reads: 1, most: 12, p99: 11, busy: 0.2 });
});

test('the runner\'s Chromium and Node are counted from its /proc by kind, an exited process\'s CPU kept, other processes left out', () => {
  const proc = mkdtempSync(join(tmpdir(), 'pair-load-'));
  const stat = (pid, name, utime, stime, start) => { mkdirSync(join(proc, String(pid)), { recursive: true }); writeFileSync(join(proc, String(pid), 'stat'), `${pid} (${name}) S ${Array.from({ length: 10 }, () => 0).join(' ')} ${utime} ${stime} 0 0 0 0 0 0 ${start} 0 0\n`); };
  try {
    stat(10, 'node', 50, 10, 1); stat(20, 'chrome', 100, 20, 2); stat(21, 'headless_shell', 5, 5, 3); stat(30, 'sh', 999, 999, 4);
    const read = runnerReader({ proc, ticks: 100 });
    assert.deepEqual(read(), { chromium: 1300, node: 600 });
    // A tab's renderer exits; its time stays counted. The browser goes on working.
    rmSync(join(proc, '21'), { recursive: true }); stat(20, 'chrome', 150, 20, 2);
    assert.deepEqual(read(), { chromium: 1800, node: 600 });
    // A new process under a pid reused is counted from its own start, never as the old one's.
    stat(20, 'chrome', 10, 0, 9);
    assert.deepEqual(read(), { chromium: 1900, node: 600 });
  } finally { rmSync(proc, { recursive: true, force: true }); }
});

test('the sampler records every container, the runner and each loop on its own, a loop that answers late holding up no host sample', async () => {
  const load = {};
  let clock = 0; const started = Date.now();
  const now = () => clock + (Date.now() - started);
  let used = 0, dbCalls = 0;
  const sampler = startSampler({ load, now, every: 50,
    containers: async () => [['web', 'a'], ['db', 'b']],
    stats: async id => { if (id === 'b' && dbCalls++ === 0) throw new Error('gone'); return { cpu_stats: { cpu_usage: { total_usage: (used += 1e6) } }, memory_stats: { usage: 1048576 } }; },
    runner: () => ({ chromium: 5, node: 7 }),
    loops: { A: () => new Promise(resolve => setTimeout(() => resolve({ began: false, ms: 1000, max: 400, p99: 300, mean: 20, busy: 0.7 }), 300)), B: () => null } });
  await new Promise(resolve => setTimeout(resolve, 260));
  await sampler.stop();
  assert.ok(load.containers.web.length >= 4, `web sampled ${load.containers.web.length} times while A's loop read was in flight`);
  assert.ok(load.runner.chromium.length >= 4 && load.runner.node.length >= 4);
  assert.deepEqual(load.loops.A.map(row => row.slice(1)), [[1000, 400, 300, 20, 0.7]]);
  assert.equal(load.loops.B, undefined, 'no candidate running, no read');
  assert.ok(load.unread >= 1, 'a failed stats read is counted, never made up');
  assert.equal(load.every, 50);
});

test('A\'s event loop is read by this install\'s key alone, each read the delay and busyness since the last one', async () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-tests' };
  assert.equal((await eventLoopAnswer(null, env)).status, 403);
  assert.equal((await eventLoopAnswer('0'.repeat(64), env)).status, 403);
  const key = await ownerKey(env);
  const first = await eventLoopAnswer(key, env);
  assert.equal(first.status, 200);
  // The loop is held 250 ms once the watch is running: the next read says so, and the one after it starts again.
  await new Promise(resolve => setTimeout(resolve, 50));
  const until = Date.now() + 250; while (Date.now() < until) { /* hold the loop */ }
  await new Promise(resolve => setTimeout(resolve, 30));
  const held = eventLoopSince();
  assert.equal(held.began, false);
  assert.ok(held.max >= 200, `the held loop's delay is read: ${held.max} ms`);
  assert.ok(held.busy > 0.5, `and it was busy: ${held.busy}`);
  await new Promise(resolve => setTimeout(resolve, 60));
  const calm = eventLoopSince();
  assert.ok(calm.max === null || calm.max < 200, `a new interval after each read: ${calm.max}`);
});

test('the database between two snapshots: its new sessions and commits a second and its busiest statements there, never a guess', () => {
  const snapshots = [
    { at: 1000, label: 'start', database: { sessions: 100, commits: 1000 }, statements: [{ id: '1', who: 'authenticated', calls: 10, ms: 50, query: 'select page' }, { id: '2', who: 'supabase_auth_admin', calls: 5, ms: 1, query: 'select sessions' }] },
    { at: 11000, label: 'end', database: { sessions: 1100, commits: 6000 }, statements: [{ id: '1', who: 'authenticated', calls: 110, ms: 1050, query: 'select page' }, { id: '2', who: 'supabase_auth_admin', calls: 205, ms: 21, query: 'select sessions' }, { id: '3', who: 'plan_board', calls: 4, ms: 8, query: 'insert view' }] },
    { at: 12000, label: 'unread', database: null, statements: null },
  ];
  assert.deepEqual(databaseBetween(snapshots, 'start', 'end'), { from: 'start', to: 'end', seconds: 10, sessions: 100, commits: 500, statements: [
    { who: 'authenticated', query: 'select page', calls: 100, ms: 1000 }, { who: 'supabase_auth_admin', query: 'select sessions', calls: 200, ms: 20 }, { who: 'plan_board', query: 'insert view', calls: 4, ms: 8 }] });
  assert.equal(databaseBetween(snapshots, 'start', 'unread'), null);
  assert.equal(databaseBetween(snapshots, 'start', 'missing'), null);
  assert.equal(databaseBetween(undefined, 'start', 'end'), null);
});

/** The open-tab, board and Agent continuity observations (#3505): evidence recorded before them has none. */
const continuityObservations = [
 'old tab: hashed board assets of the board page',
 'broken fixture: hashed board assets from another build',
 'old tab: service worker kept across the switch and rollback',
 'broken fixture: the service worker was lost',
 'board page: refresh choice only on readiness, withdrawn on rollback, no forced reload or layout shift',
 'broken fixture: the refresh choice stayed after rollback',
 'broken fixture: a newer version reloaded the board page',
 "board page: the two Members' live streams each carried every event once, in order",
 "board page: the second Member's live stream carried every event once, in order",
 "broken fixture: a live event missed the second Member's tab",
 'two Members and a board Agent: list, comments and move kept once',
 "broken fixture: a Member's comment stored twice",
 'two Members and a board Agent: each act and history entry names its own actor',
 "broken fixture: an Agent's act recorded as another actor",
 "revoked access: a removed Member's read and socket are refused",
 'broken fixture: a removed Member still read the board',
 'Screen control: safe transfer to the second Member after the Owner gave it back',
 'broken fixture: a Screen transfer left two holders',
 'candidate kept for its open tab, not retired on elapsed time',
 'broken fixture: candidate retired on a timer with its tab open',
];

test('the run after the fix (docs/measurements/pair-handoff-load.md) is judged as its report says: the database no longer churns, A no longer starves, every failure a wait', async () => {
  const { readFileSync } = await import('node:fs');
  const { fixtureCoverage, judgeAgain, overall } = await import('../scripts/pair-handoff-verdict.mjs');
  const { spansOf } = await import('../scripts/pair-handoff-report.mjs');
  const run = JSON.parse(readFileSync('docs/measurements/pair-handoff-load/evidence-a88adcc.json', 'utf8'));
  const verdicts = judgeAgain(run);
  const named = verdict => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(run.revision.slice(0, 7), 'a88adcc');
  assert.equal(overall(verdicts), 'no-go');
  assert.match(readFileSync('docs/measurements/pair-handoff-load.md', 'utf8'), /NO-GO, 281 \/ 6 \/ 1/);
  // Today's grader also finds the three placement observations it predates (#3755), the later rewind fixture and the
  // #3505 continuity observations missing: inconclusive, judged on their own, never part of the run's verdict.
  assert.deepEqual([named('pass').length, named('fail').length, named('inconclusive').length], [281, 6, 5 + continuityObservations.length]);
  assert.ok(named('fail').every(name => name.startsWith('continuity: ') && /waited \d+ ms for its answer, over 1000 ms$/.test(verdicts[name].reason)));
  const coverage = fixtureCoverage(run);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [['broken fixture: failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back', 'placement control: the browser and probes on the install\'s own host', 'placement control: the browser and probes on a host not identified', ...continuityObservations.filter(name => name.startsWith('broken fixture:'))], [], 82]);
  // In the gate: the database opens no new session a request, and A's loop has room.
  const gate = databaseBetween(run.load.database, 'the gate\'s start', 'the gate\'s end');
  assert.ok(gate.sessions < 1, `new sessions a second in the gate: ${gate.sessions}`);
  const span = spansOf(run).find(found => found.name.startsWith('baseline gate'));
  const host = loadIn(run.load, span);
  assert.ok(host.cpu.find(found => found.name === 'db').share < 0.5, 'the database under half a CPU');
  assert.ok(host.loops.A.busy < 0.75, `A's loop busy ${host.loops.A.busy}`);
});

test('a slow request keeps its own gateway line and its render\'s owner read, split by upstream; a quick one keeps none, a lost line is named (#5355)', () => {
  // A line as the gateway writes it (scripts/pair-routing.mjs logFormat): ended at `end` s, having taken `took` s.
  const line = (end, uri, upstream, request, took, render, connect, head, answered) => [end, '172.18.0.1', 'GET', uri, 'secret-marker', upstream, '200', '-', '-', '-', '-', request, '900', took, render, connect, head, answered].join('|');
  const log = parseGatewayLog([
    line('102.100', '/c/acme-1/home', '172.18.0.9:3000', 'slow', '2.100', '-', '0.001', '2.050', '2.080'),
    line('101.900', '/api/open-turns', '172.18.0.5:3000', 'read', '1.700', 'slow', '0.002', '1.690', '1.695'),
    line('101.950', '/api/open-turns', '172.18.0.5:3000', 'other', '1.700', 'quick', '0.002', '1.690', '1.695'),
    line('103.000', '/c/acme-1/home', '172.18.0.9:3000', 'quick', '0.300', '-', '0.001', '0.250', '0.290'),
    line('105.500', '/c/acme-1/home', '172.18.0.9:3000, 172.18.0.5:3000', 'second', '1.500', '-', '-, 0.001', '-, 0.390', '1.100, 0.400'),
    line('107.000', '/api/health', '172.18.0.77:3000', 'stranger', '1.200', '-', '0.001', '1.190', '1.200'),
  ].join('\n'), new Map([['172.18.0.9', 'candidate'], ['172.18.0.5', 'web']]));
  const journeys = {
    'member page': [
      { at: 0, end: 2127, status: 200, identity: 'B', request: 'slow' }, { at: 900, end: 1210, status: 200, identity: 'B', request: 'quick' },
      { at: 4000, end: 5510.04, status: 200, identity: 'A', request: 'second' }, { at: 6000, end: 7100, status: 200, identity: 'B', request: 'gone' },
      { at: 8000, end: 9000, status: 200, identity: 'B', request: 'quick' },
    ],
    health: [{ at: 5000, end: 6250, status: 200, request: 'stranger' }, { at: 7000, end: 17000, error: 'TimeoutError' }, { at: 7100 }],
  };
  const found = slowRequests(journeys, log, { over: 1000 });
  assert.deepEqual(found, [
    { journey: 'member page', at: 0, waited: 2127, status: 200, build: 'B', took: 2100, gateway: 20, upstreams: [{ to: 'candidate', connect: 1, head: 2050, answered: 2080 }],
      ownerReads: [{ after: 200, status: 200, took: 1700, gateway: 5, upstreams: [{ to: 'web', connect: 2, head: 1690, answered: 1695 }] }] },
    // One that went on to a second upstream shows both times.
    { journey: 'member page', at: 4000, waited: 1510, status: 200, build: 'A', took: 1500, gateway: 0, upstreams: [{ to: 'candidate', connect: null, head: null, answered: 1100 }, { to: 'web', connect: 1, head: 390, answered: 400 }], ownerReads: [] },
    { journey: 'health', at: 5000, waited: 1250, status: 200, build: null, took: 1200, gateway: 0, upstreams: [{ to: 'unnamed', connect: 1, head: 1190, answered: 1200 }], ownerReads: [] },
    // No line of its own, or no answer that named one: said, never left out.
    { journey: 'member page', at: 6000, waited: 1100, status: 200, build: 'B', missing: 'no line in the gateway\'s log', ownerReads: [] },
    { journey: 'health', at: 7000, waited: 10000, status: null, build: null, missing: 'no answer named its request', ownerReads: [] },
  ]);
  assert.doesNotMatch(JSON.stringify(found), /172\.|secret-marker|acme/, 'no address, marker or path is kept');
});
