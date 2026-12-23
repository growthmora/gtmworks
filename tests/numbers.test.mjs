import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { agentsWeek, agentCounts, costEach, feedSince, parsePeriod } from '../lib/numbers.mjs';
import { engineServing } from './engine-records.mjs';
import { createRoutine, readRoutineWeek } from '../lib/engine/routines.mjs';

// #4199: what a sale or a lead cost is worked out from two apps' readings only when both were read, for the same days and in
// one currency; otherwise it is unavailable and says why, never a number.
const days = { since: '2026-12-16', until: '2026-12-22' };
const spent = (...spend) => ({ ...days, state: 'read', at: 200, spend: spend.map(([currency, value]) => ({ currency, value })) });
const sold = (count, ...revenue) => ({ ...days, state: 'read', at: 100, count, revenue: revenue.map(([currency, value]) => ({ currency, value })) });

test('the cost per sale is the spend over the sales, dated by the older reading', () => {
 assert.deepEqual(costEach(spent(['EGP', '1200.50']), sold(50, ['EGP', '9000'])), { currency: 'EGP', value: 24.01, at: 100 });
 assert.deepEqual(costEach(spent(['EGP', '0']), sold(5, ['EGP', '9000'])), { currency: 'EGP', value: 0, at: 100 });
 // A lead has no currency of its own.
 assert.deepEqual(costEach(spent(['USD', '100']), { ...days, state: 'read', at: 300, count: 40 }), { currency: 'USD', value: 2.5, at: 200 });
});

test('the cost per sale needs both apps read, for the same days, in one currency, and a sale', () => {
 const egp = ['EGP', '1200'], unread = { ...days, state: 'unread' };
 for (const [spend, counted] of [[null, sold(5, egp)], [spent(egp), null], [unread, sold(5, egp)], [spent(egp), unread], [spent(egp), { ...sold(5, egp), since: '2026-12-15' }], [{ ...spent(egp), until: '2026-12-21' }, sold(5, egp)]])
  assert.deepEqual(costEach(spend, counted), { why: 'unread' });
 assert.deepEqual(costEach(spent(egp), sold(0)), { why: 'none' });
 for (const [spend, counted] of [[spent(egp), sold(5, ['USD', '9'])], [spent(egp), sold(5, egp, ['USD', '9'])], [spent(egp, ['USD', '9']), sold(5, egp)], [spent(egp, ['USD', '9']), { ...days, state: 'read', at: 1, count: 5 }]])
  assert.deepEqual(costEach(spend, counted), { why: 'currencies' });
});

test('an unknown period is the last 7 days', () => {
 assert.equal(parsePeriod('30'), '30');
 assert.equal(parsePeriod('90'), '7');
 assert.equal(parsePeriod(undefined), '7');
 assert.equal(feedSince(Date.parse('2026-11-13T12:00:00Z')), '2026-11-06T12:00:00.000Z');
});

// The reference's demo figures (design-reference/app.js: DATA, PRICE and the dashboard's sample-data line, read once
// when #35 was built; #271 keeps CI off the frozen reference) are not in the product's source, catalogues or styles.
test('no demo figure from the reference is in the build', () => {
 const files = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]);
 const product = [...files('app'), ...files('lib'), ...files('components')].filter(file => /\.(tsx?|mjs|css|json)$/.test(file));
 assert.ok(product.some(file => file.endsWith(join('numbers', 'page.tsx'))), 'the Numbers page is scanned');
 const figures = ['3480', '3,480', '2150', '2,150', '5210', '50400', '50,400', '14900', '9300', '22800', '196800', '2400', '2,400', '5,630', '55,200', '29.3', 'بيانات تجريبية للنموذج', 'Sample data for this prototype', 'سعر الكورس', 'Course price'];
 for (const file of product) {
  const source = readFileSync(file, 'utf8');
  // A figure counts only as itself, not inside a longer number (24000 is not 2400).
  for (const value of figures) assert.ok(!new RegExp(`(?<![\\d.,])${value.replace(/[.]/g, '\\.')}(?![\\d,]|\\.\\d)`).test(source), `${file} carries the reference's demo figure ${value}`);
 }
});

// "What the agents did this week" reads the Engine's board (#3284): a Task an Agent finished in the last seven days, and
// one it stopped on (a question it waits with, or the Engine's stop after repeated failures), newest first, each with its
// Agent and when. A Task with no Agent, one finished before the week, and one still moving are none of it.
test('the agents\' week is the board\'s Tasks an Agent finished or stopped on in the last seven days, newest first', () => {
 const now = 1_800_000_000, day = 86400, ads = { id: 'a1', name: 'Ads' };
 const card = fields => ({ id: 't_0', title: '', column: 'ready', symbol: null, agent: ads, comments: 0, createdAt: now - 9 * day, completedAt: null, stoppedAt: null, warnings: null, ...fields });
 const cards = [
  card({ id: 't_done', title: 'Post copy', column: 'done', completedAt: now - 2 * day }),
  card({ id: 't_old', title: 'Old post', column: 'done', completedAt: now - 8 * day }),
  card({ id: 't_failed', title: 'Weekly report', column: 'blocked', symbol: { kind: 'failed' }, stoppedAt: now - day, warnings: { count: 2, severity: 'error', kinds: ['gave_up'], latestAt: now - day } }),
  card({ id: 't_asks', title: 'Which tone?', column: 'blocked', symbol: { kind: 'question' }, createdAt: now - 3 * day, stoppedAt: now - 3 * day }),
  card({ id: 't_stale', title: 'Long stuck', column: 'blocked', symbol: { kind: 'question' }, createdAt: now - 20 * day, stoppedAt: now - 20 * day }),
  card({ id: 't_loose', title: 'No agent', column: 'done', agent: null, completedAt: now - day }),
  card({ id: 't_run', title: 'Running', column: 'running', symbol: { kind: 'working' }, createdAt: now - day }),
 ];
 assert.deepEqual(agentsWeek(cards, now * 1000).map(({ id, kind, at, agent }) => [id, kind, at, agent.name]), [
  ['t_failed', 'failed', now - day, 'Ads'],
  ['t_done', 'finished', now - 2 * day, 'Ads'],
  ['t_asks', 'asks', now - 3 * day, 'Ads'],
 ]);
 assert.deepEqual(agentsWeek([], now * 1000), []);
});

// #3402: a Routine's runs are the Agent's work too. The Engine keeps each run of each job (GET /api/cron/jobs/<id>/runs);
// a Routine run makes no Task and no log row, so the week reads them from the Engine and counts this week's alone, one
// line a Routine: its Agent, its name, how many times it ran, when it last ran and whether that run failed.
test('a Routine that ran twice this week and once last week is one week line naming its Agent, the Routine and 2 runs (#3402)', async () => {
 const company = '10000000-0000-0000-0000-000000000001', profile = 'ag-3a000000000000000000000000000011';
 const fake = await engineServing(company);
 try {
  fake.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {} });
  const connection = { address: fake.address, managementAddress: fake.managementAddress, profile, key: 'test-only-key' };
  const { routine } = await createRoutine(connection, { name: 'Meta ads daily numbers', prompt: 'Read the ads', schedule: '0 9 * * *' });
  const now = Math.floor(Date.now() / 1000), day = 86400;
  for (const at of [now - 8 * day, now - 2 * day, now - 3600])
   fake.settings.sessions.set(`cron_${routine.id}_${at * 1000}`, { profile, started_at: at, ended_at: at + 60, active: false, messages: [] });
  const read = await readRoutineWeek(connection, { since: now - 7 * day });
  assert.equal(read.state, 'found');
  const ads = { id: '3a000000-0000-0000-0000-000000000011', name: 'Meta ads manager' };
  const lines = agentsWeek([], now * 1000, [{ agent: ads, routines: read.routines }]);
  assert.deepEqual(lines.map(({ id, title, agent, kind, runs, at, failed }) => [id, title, agent.name, kind, runs, at, failed]),
   [[routine.id, 'Meta ads daily numbers', 'Meta ads manager', 'routine', 2, now - 3600, false]]);
  // A Routine that has not run this week is no line.
  assert.deepEqual(agentsWeek([], (now + 7 * day) * 1000, [{ agent: ads, routines: read.routines }]), []);
  // Its last run failed: the line says so, which the Engine says of the job as the run ends.
  const job = fake.settings.cron.get(profile)[0];
  const week = async () => agentsWeek([], now * 1000, [{ agent: ads, routines: (await readRoutineWeek(connection, { since: now - 7 * day })).routines }]);
  Object.assign(job, { last_status: 'error', last_run_at: new Date((now - 3540) * 1000).toISOString() });
  assert.deepEqual((await week()).map(line => [line.runs, line.failed, line.capped]), [[2, true, false]]);
  // The job's status names an earlier run than the history's newest (a run ended between the two reads, #3449 review):
  // nothing is said of the newest.
  job.last_run_at = new Date((now - 2 * day) * 1000).toISOString();
  assert.deepEqual((await week()).map(line => line.failed), [false]);
  // A history that held as many runs as were asked, all this week, is a lower bound (#3449 review).
  for (let n = 1; n <= 100; n++) fake.settings.sessions.set(`cron_${routine.id}_${(now - 60 * n) * 1000}`, { profile, started_at: now - 60 * n, ended_at: now - 60 * n + 1, active: false, messages: [] });
  const capped = await readRoutineWeek(connection, { since: now - 7 * day });
  assert.deepEqual(capped.routines.map(routine => [routine.runs.length, routine.capped]), [[100, true]]);
  assert.deepEqual(agentsWeek([], now * 1000, [{ agent: ads, routines: capped.routines }]).map(line => [line.runs, line.capped]), [[100, true]]);
  // A history that cannot be read is counted unread, never as a Routine that did not run.
  fake.settings.cronRunsMalformed = true;
  assert.deepEqual(await readRoutineWeek(connection, { since: now - 7 * day }), { state: 'found', routines: [], unread: 1 });
  // #4510: a plugin of an earlier release has no read of the week, whose histories are then read one by one, to the same answer.
  fake.settings.cronRunsMalformed = false; fake.settings.pluginRouteGone = true;
  assert.deepEqual(await readRoutineWeek(connection, { since: now - 7 * day }), capped);
  fake.settings.cronRunsMalformed = true;
  assert.deepEqual(await readRoutineWeek(connection, { since: now - 7 * day }), { state: 'found', routines: [], unread: 1 });
 } finally { await fake.close(); }
});

// #3449 review: a Routine whose history held more runs this week than were read says it ran at least that many times.
test('a Routine read to the Engine\'s limit is a lower bound, and a run that left the week since makes it exact again', () => {
 const now = 1_800_000_000, ads = { id: 'a1', name: 'Ads' };
 const runs = Array.from({ length: 100 }, (_, n) => ({ at: now - 60 * (n + 1) }));
 const line = routines => agentsWeek([], now * 1000, [{ agent: ads, routines }])[0];
 assert.deepEqual([line([{ id: 'abc123', name: 'Hourly', runs, failed: false, capped: true }]).runs, line([{ id: 'abc123', name: 'Hourly', runs, failed: false, capped: true }]).capped], [100, true]);
 assert.equal(line([{ id: 'abc123', name: 'Hourly', runs, failed: false, capped: false }]).capped, false);
});

// The week's Routine lines sit among its Tasks, newest first.
test('the week\'s Routine lines and Task lines are one list, newest first (#3402)', () => {
 const now = 1_800_000_000, day = 86400, ads = { id: 'a1', name: 'Ads' };
 const task = { id: 't_done', title: 'Post copy', column: 'done', symbol: null, agent: ads, completedAt: now - 2 * day };
 const routines = [{ agent: ads, routines: [{ id: 'abc123', name: 'Daily numbers', runs: [{ at: now - day }, { at: now - 3 * day }], failed: false }] }];
 assert.deepEqual(agentsWeek([task], now * 1000, routines).map(line => [line.kind, line.id, line.at]), [['routine', 'abc123', now - day], ['finished', 't_done', now - 2 * day]]);
});

// #3339: a stop is dated by when the Engine stopped the Task, never by its warnings, which the Engine recomputes at every
// read and so name the moment of the read; a Task the Engine finished this week and a person has since archived
// (archivedDone, lib/company-board.mjs) is still the week's finished work.
// #3338: every board is read, and an import keeps a board's Task ids, so two boards may hold one id: each line names its
// own board, and a screen opens each on it, never the other's.
test('a stop reads at the Engine\'s own stop time, an old one leaves the week, a finished Task stays after it is archived, and each line names its board (#3339, #3338)', () => {
 const now = 1_800_000_000, day = 86400, ads = { id: 'a1', name: 'Ads' };
 const card = fields => ({ id: 't_0', title: '', column: 'ready', symbol: null, agent: ads, comments: 0, createdAt: now - 9 * day, completedAt: null, stoppedAt: null, ...fields });
 // The warnings name this read's moment; the stop two days ago does not move.
 const fresh = card({ id: 't_fresh', column: 'blocked', symbol: { kind: 'failed' }, stoppedAt: now - 2 * day, warnings: { latestAt: now } });
 assert.deepEqual(agentsWeek([fresh], now * 1000).map(line => [line.id, line.kind, line.at]), [['t_fresh', 'failed', now - 2 * day]]);
 // Nine days on, the stop has left the week even while a read flags it now.
 const old = card({ id: 't_old', column: 'blocked', symbol: { kind: 'failed' }, stoppedAt: now - 9 * day, warnings: { latestAt: now } });
 assert.deepEqual(agentsWeek([old], now * 1000), []);
 // A question made eight days ago that asked today reads today, not when it was made.
 const asked = card({ id: 't_asked', column: 'blocked', symbol: { kind: 'question' }, createdAt: now - 8 * day, stoppedAt: now - 60 });
 assert.deepEqual(agentsWeek([asked], now * 1000).map(line => [line.kind, line.at]), [['asks', now - 60]]);
 // A stop whose time this read did not carry is left out, never dated by the Task's making.
 const unread = card({ id: 't_unread', column: 'blocked', symbol: { kind: 'failed' }, createdAt: now - day, stoppedAt: null });
 assert.deepEqual(agentsWeek([unread], now * 1000), []);
 // A Task finished this week and archived since is the week's finished work, as the archived list hands it to the browser.
 const archived = card({ id: 't_archived', title: 'Weekly report', column: 'done', completedAt: now - 2 * day });
 assert.deepEqual(agentsWeek([archived], now * 1000).map(line => [line.id, line.kind, line.at]), [['t_archived', 'finished', now - 2 * day]]);
 // Two boards may hold Cards with one id: each line carries its own board (none when the read names none), so a screen
 // opens each on its board.
 const sands = (board, completedAt) => card({ id: 't_same', title: 'Weekly report', column: 'done', completedAt, board: { slug: board, name: board === 'default' ? 'Default' : 'Nile Academy' } });
 assert.deepEqual(agentsWeek([sands('default', now - day), sands('nile', now - 2 * day)], now * 1000).map(({ id, board, at }) => [id, board, at]),
  [['t_same', 'default', now - day], ['t_same', 'nile', now - 2 * day]]);
 const withoutBoard = sands('default', now - day);
 delete withoutBoard.board;
 assert.deepEqual(agentsWeek([withoutBoard], now * 1000).map(line => line.board), [null], 'a line of a board read that names none carries none');
});

// #3369: Numbers' Agents' work counts the Tasks an Agent finished and stopped on in the page's period, from the board's
// week read and the finished Tasks a person has since archived. A Task with no Agent, one whose stop that read did not
// carry, and one on two boards with one id (each board's own) are read as the Agents' week reads them.
test('the Agents\' figures count finished and stopped Tasks of the period, from the board and its archived finished Tasks (#3369)', () => {
 const now = 1_800_000_000, day = 86400, ads = { id: 'a1', name: 'Ads' };
 const card = fields => ({ id: 't_0', column: 'ready', symbol: null, agent: ads, completedAt: null, stoppedAt: null, ...fields });
 const cards = [
  card({ id: 't_done', column: 'done', completedAt: now - 2 * day }),
  card({ id: 't_old', column: 'done', completedAt: now - 40 * day }),
  card({ id: 't_failed', column: 'blocked', symbol: { kind: 'failed' }, stoppedAt: now - day }),
  card({ id: 't_asks', column: 'blocked', symbol: { kind: 'question' }, stoppedAt: now - 20 * day }),
  card({ id: 't_stale', column: 'blocked', symbol: { kind: 'question' }, stoppedAt: now - 40 * day }),
  card({ id: 't_loose', column: 'done', agent: null, completedAt: now - day }),
  card({ id: 't_run', column: 'running', symbol: { kind: 'working' } }),
 ];
 assert.deepEqual(agentCounts(cards, [], 7, now * 1000), { finished: 1, stopped: 1 });
 assert.deepEqual(agentCounts(cards, [], 30, now * 1000), { finished: 1, stopped: 2 }, 'the 30-day period takes the question three weeks old');
 // A stopped Task whose stop the read did not carry leaves the count unknown, never a zero it does not know (#3369).
 const unread = card({ id: 't_unread', column: 'blocked', symbol: { kind: 'failed' }, stoppedAt: null });
 assert.deepEqual(agentCounts([...cards, unread], [], 7, now * 1000), { finished: 1, stopped: null });
 // A finished Task archived since is still the period's work, and the live copy of one id would count once.
 const archived = card({ id: 't_archived', column: 'done', completedAt: now - 9 * day, board: { slug: 'default', name: 'Default' } });
 assert.deepEqual(agentCounts(cards, [archived, card({ id: 't_done', column: 'done', completedAt: now - 2 * day })], 30, now * 1000), { finished: 2, stopped: 2 });
 // Two boards may hold one id: each board's Task counts, as each has its own line.
 const same = at => card({ id: 't_same', column: 'done', completedAt: at, board: { slug: at === now - day ? 'default' : 'nile', name: 'x' } });
 assert.deepEqual(agentCounts([same(now - day), same(now - 2 * day)], [], 7, now * 1000), { finished: 2, stopped: 0 });
 assert.deepEqual(agentCounts([], [], 7, now * 1000), { finished: 0, stopped: 0 });
});
