import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadByWindow, percentile, reportTables, savedByJourney, usableContent } from '../scripts/pair-handoff-report.mjs';
import { fixtureCoverage, judgeAgain, overall } from '../scripts/pair-handoff-verdict.mjs';

/** The placement controls (#3755): evidence recorded before them has none. */
const placementControls = ['placement control: the browser and probes on the install\'s own host', 'placement control: the browser and probes on a host not identified'];
/** The rewind fixture recorded since #3652's later press fix: evidence before it has none. */
const rewindFixture = 'broken fixture: failure: mismatched candidate, after an acknowledged write: the acknowledged choice rewound after the route back';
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
const continuityFixtures = continuityObservations.filter(name => name.startsWith('broken fixture:'));
const missingContinuity = continuityObservations.map(name => `missing: ${name}`);

// #3652: the pair proof's report is made from its evidence alone (scripts/pair-handoff-report.mjs), so the trigger to
// save of every write, per journey, and each journey's usable-content timings are the evidence's, never typed by hand.
const writes = [
  { journey: 'a card move', phase: 'baseline: A alone, no update', triggered: 100, answered: 60, statuses: [200], rows: 1, saved: 31.5 },
  { journey: 'a comment through the Plan board gate', phase: 'switch: page parts routed to B', triggered: 900, answered: 70, statuses: ['dropped', 201], rows: 1, saved: 44 },
  { journey: 'a comment through the Plan board gate', phase: 'failures: slow', triggered: 1500, answered: 12, statuses: [502], rows: 0, saved: null },
  { journey: 'a comment through the Plan board gate', phase: 'failures: slow', triggered: 1900, answered: 80, statuses: [201], rows: 1, saved: 20 },
];
const samples = Array.from({ length: 40 }, (_, index) => ({ at: 10 + index * 100, end: 10 + index * 100 + 320, ok: true, status: 200 }));
const evidence = { format: 3652, phases: [{ at: 0, name: 'baseline: A alone, no update' }, { at: 2000, name: 'warm-up: B' }, { at: 3000, name: 'adverse: x' }], failures: { from: 3500, to: 4100, cases: [] }, journeys: { 'member page': samples }, writes, observations: {} };

test('trigger to save per journey: the writes saved once timed, the refused ones counted, each journey apart', () => {
  assert.equal(percentile([5, 1, 3], 0.5), 3);
  assert.equal(percentile([], 0.5), null);
  assert.deepEqual(savedByJourney(writes), [
    { journey: 'a card move', writes: 1, saved: 1, notSaved: 0, answerP50: 60, answerMax: 60, savedP50: 31.5, savedP95: 31.5, savedMax: 31.5 },
    { journey: 'a comment through the Plan board gate', writes: 3, saved: 2, notSaved: 1, answerP50: 70, answerMax: 80, savedP50: 44, savedP95: 44, savedMax: 44 }]);
  const report = reportTables(evidence);
  assert.match(report, /\| a comment through the Plan board gate \| 3 \| 2 \| 1 \| 70 \| 80 \| 44 \| 44 \| 44 \|/);
  assert.match(report, /\| failures \| a comment through the Plan board gate \| 1500 \| 502 \| 12 \| 0 \|  \|/);
  assert.match(report, /Every write \(4\)/);
  // Evidence from before #3652 says it holds no timed write, never an empty table.
  assert.match(reportTables({ ...evidence, writes: undefined }), /The evidence holds no timed write/);
});

test('usable content per journey by the run\'s own phases: answers, the median gap between sends and the most in flight', () => {
  const baseline = usableContent(evidence).find(found => found.span === 'baseline (A alone, no update)');
  assert.deepEqual(baseline, { journey: 'member page', span: 'baseline (A alone, no update)', samples: 20, errors: 0, closed: 0, p50: 320, p95: 320, max: 320, cadence: 100, overlap: 4 });
  assert.match(reportTables(evidence), /\| member page \| baseline \(A alone, no update\) \| 20 \| 0 \| 0 \| 320 \| 320 \| 320 \| 100 \| 4 \|/);
  assert.match(reportTables(evidence), /^\*\*Judged again: /);
});

test('the rerun posted on #3652 keeps its eight failures judged again, and what it predates (the baseline gate, a fault landing once the commit took effect) is never certified by it', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const named = (/** @type {string} */ verdict) => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(rerun.revision, '31ec5ff93285e803e1d5ce66bb10aac1736e4b7a');
  assert.equal(overall(verdicts), 'no-go');
  // Its report (docs/measurements/pair-handoff-rerun.md) judged it 271 pass, 8 fail, 2 inconclusive with the grader of
  // its time; the same eight waits over 1000 ms still fail.
  assert.match(readFileSync('docs/measurements/pair-handoff-rerun.md', 'utf8'), /271 pass, 8 fail, 2 inconclusive/);
  assert.equal(named('fail').length, 8);
  assert.ok(named('fail').every(name => name.startsWith('continuity: ')));
  // Recorded before the follow-up: its gate and fixtures missing, its faults during the commit not certified.
  for (const journey of ['signed-out page', 'member page', 'Add-on API', 'health', 'Plan board through the gate']) assert.equal(verdicts[`missing: baseline: ${journey}, A alone under the probes`].verdict, 'inconclusive');
  for (const kind of ['slow', 'unready', 'mismatched', 'dead']) assert.equal(verdicts[`failure: ${kind} candidate, during commit: routing`].verdict, 'inconclusive');
  // Its own fixtures, the 80 of its format, were all caught.
  const coverage = fixtureCoverage(rerun);
  // And the placement control (#3755) and the rewind fixture, which no run before them recorded.
  assert.deepEqual(coverage.missing, ['broken fixture: a dirty baseline, A alone waiting over the limit', rewindFixture, 'broken fixture: a kill during the commit fired before it took effect', ...placementControls, ...continuityFixtures]);
  assert.deepEqual(coverage.missed, []);
  assert.equal(coverage.caught, 80);
});

test('the gated rerun posted on #3652 is NO-GO on a clean baseline: every gate passes, every fault during the commit landed once it took effect, all 82 fixtures caught, and its failures are waits over 1000 ms', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-gated-rerun/evidence-5aafc88.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const named = (/** @type {string} */ verdict) => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(rerun.revision, '5aafc88a8f970a15c01895461923667ab589ea06');
  assert.equal(overall(verdicts), 'no-go');
  // Its report (docs/measurements/pair-handoff-gated-rerun.md) says what this grader finds.
  assert.match(readFileSync('docs/measurements/pair-handoff-gated-rerun.md', 'utf8'), /250 pass, 37 fail, 1 inconclusive/);
  // Judged by today's grader, the three placement observations it predates (#3755) and the later rewind fixture are
  // missing, so inconclusive; they are judged on their own, never part of the run's verdict.
  assert.deepEqual([named('pass').length, named('fail').length, named('inconclusive').length], [250, 37, 5 + continuityObservations.length]);
  assert.ok(named('fail').every(name => name.startsWith('continuity: ') && /waited \d+ ms for its answer, over 1000 ms$/.test(verdicts[name].reason)));
  // A clean baseline: no continuity verdict is held back for it.
  for (const journey of ['signed-out page', 'member page', 'Add-on API', 'health', 'Plan board through the gate']) assert.equal(verdicts[`baseline: ${journey}, A alone under the probes`].verdict, 'pass');
  assert.ok(Object.values(verdicts).every(judged => !/^baseline not clean/.test(judged.reason)));
  // Every fault during the commit landed once the commit took effect, and was routed back.
  for (const kind of ['slow', 'unready', 'mismatched', 'dead']) assert.equal(verdicts[`failure: ${kind} candidate, during commit: routing`].verdict, 'pass');
  const coverage = fixtureCoverage(rerun);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [[rewindFixture, ...placementControls, ...continuityFixtures], [], 82]);
});

test('the 2000 ms rerun posted on #3652 is NO-GO with one wait over 2000 ms, all 84 fixtures caught, and same-host placement not blocking the verdict', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-2000ms-rerun/evidence-35958a48.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  assert.equal(rerun.revision, '35958a483d2fb9a79a33ec48c9140064efff3d42');
  assert.equal(rerun.blindLimitMs, 2000);
  assert.equal(rerun.placement.where, 'same host');
  assert.equal(overall(verdicts), 'no-go');
  const report = readFileSync('docs/measurements/pair-handoff-2000ms-rerun.md', 'utf8');
  assert.match(report, /288 pass, 1 fail, 2 inconclusive/);
  assert.match(report, /13 requests over 2000 ms/);
  assert.match(report, /Coherent pairs — a harness fault/);
  const failed = Object.entries(verdicts).filter(([, judged]) => judged.verdict === 'fail').map(([name]) => name);
  assert.deepEqual(failed, ['continuity: member page, slow candidate, after an acknowledged write']);
  assert.match(verdicts[failed[0]].reason, /waited 2645 ms for its answer, over 2000 ms/);
  const placement = verdicts['placement: the browser and probes on another host than the install'];
  assert.equal(placement.verdict, 'inconclusive');
  assert.match(placement.reason, /same host/);
  const coverage = fixtureCoverage(rerun);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [[rewindFixture, ...continuityFixtures], [], 84]);
});

test('the final rerun posted on #3652 is GO on main b761aa1e: 290 pass, 0 fail, 84 fixtures caught, with the later rewind fixture missing', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-final-rerun/evidence-b761aa1e.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const named = (/** @type {string} */ verdict) => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(rerun.revision, 'b761aa1eb9387f82de6d6924538996e32e13261f');
  assert.equal(rerun.blindLimitMs, 2000);
  assert.equal(rerun.placement.where, 'same host');
  // Judged by today's grader, the rewind fixture this run predates is missing, so its verdict is inconclusive now.
  assert.equal(overall(verdicts), 'inconclusive');
  assert.deepEqual([named('pass').length, named('fail').length], [290, 0]);
  assert.deepEqual(named('inconclusive'), ['placement: the browser and probes on another host than the install', 'missing: ' + rewindFixture, ...missingContinuity]);
  assert.match(verdicts['placement: the browser and probes on another host than the install'].reason, /same host/);
  const report = readFileSync('docs/measurements/pair-handoff-final-rerun.md', 'utf8');
  assert.match(report, /Verdict of the evidence: GO/);
  assert.match(report, /290 pass, 0 fail, 1 inconclusive/);
  assert.match(report, /all 51 writes were saved once/);
  assert.match(report, /all 9 marked failover cases fell back/);
  const coverage = fixtureCoverage(rerun);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [[rewindFixture, ...continuityFixtures], [], 84]);
});

test('the closing rerun posted on #3652 is NO-GO on main 0813419: 289 pass, 1 fail (a choice not kept), placement the only inconclusive, all 84 fixtures caught', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-closing-rerun/evidence-0813419.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const named = (/** @type {string} */ verdict) => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(rerun.revision, '08134196663867dec75c7b930d47d067e49bf05a');
  assert.equal(rerun.blindLimitMs, 2000);
  assert.equal(rerun.placement.where, 'same host');
  assert.equal(overall(verdicts), 'no-go');
  assert.deepEqual([named('pass').length, named('fail').length, named('inconclusive').length], [289, 1, 2 + continuityObservations.length]);
  assert.deepEqual(named('fail'), ['failure: mismatched candidate, after an acknowledged write: writes across the failure exactly once']);
  assert.match(verdicts[named('fail')[0]].reason, /1 lost, 0 duplicated/);
  assert.deepEqual(named('inconclusive'), ['placement: the browser and probes on another host than the install', 'missing: ' + rewindFixture, ...missingContinuity]);
  const report = readFileSync('docs/measurements/pair-handoff-closing-rerun.md', 'utf8');
  assert.match(report, /Verdict of the evidence: NO-GO/);
  assert.match(report, /289 pass, 1 fail, 1 inconclusive/);
  assert.match(report, /longest single request wait was \*\*1611 ms\*\*/);
  assert.match(report, /No request in the run exceeded 2000 ms/);
  const coverage = fixtureCoverage(rerun);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [[rewindFixture, ...continuityFixtures], [], 84]);
});

test('the GO rerun posted on #3652 after the later-press fix is GO on main ac9782f: 291 pass, 0 fail, placement the only inconclusive, all 85 fixtures caught, and the later press got no 200', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-go-rerun/evidence-ac9782f.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const named = (/** @type {string} */ verdict) => Object.entries(verdicts).filter(([, judged]) => judged.verdict === verdict).map(([name]) => name);
  assert.equal(rerun.revision, 'ac9782f25e400443477d7649b33350c965b1a9e0');
  assert.equal(rerun.blindLimitMs, 2000);
  assert.equal(rerun.placement.where, 'same host');
  // Judged by today's grader, the #3505 observations this run predates are missing, so its verdict is inconclusive now.
  assert.equal(overall(verdicts), 'inconclusive');
  assert.deepEqual([named('pass').length, named('fail').length, named('inconclusive')], [291, 0, ['placement: the browser and probes on another host than the install', ...missingContinuity]]);
  assert.match(verdicts['placement: the browser and probes on another host than the install'].reason, /same host/);
  const mismatched = rerun.failures.cases.find(found => found.label === 'mismatched candidate, after an acknowledged write');
  assert.deepEqual([mismatched.ack.before, mismatched.ack.acknowledged, mismatched.ack.later, mismatched.ack.readBack], ['30', '60', '120', '60']);
  assert.equal(mismatched.stray.actions[0].status, 502);
  assert.equal(mismatched.stray.actions[0].whole, true);
  assert.equal(mismatched.stray.actions[0].bytes, 559);
  assert.equal(mismatched.stray.actions[0].recorded, true);
  assert.equal(typeof mismatched.stray.pressedAt, 'number');
  assert.equal(typeof mismatched.stray.answeredAt, 'number');
  assert.equal(typeof mismatched.stray.drainedAt, 'number');
  const report = readFileSync('docs/measurements/pair-handoff-go-rerun.md', 'utf8');
  assert.match(report, /Verdict of the evidence: GO/);
  assert.match(report, /291 pass, 0 fail, 1 inconclusive/);
  assert.match(report, /all \*\*85\*\* expected broken fixtures recorded and caught/);
  assert.match(report, /got \*\*502\*\* \(slow, unready, mismatched\) or \*\*504\*\* \(dead\), never a 200 again/);
  const coverage = fixtureCoverage(rerun);
  assert.deepEqual([coverage.missing, coverage.missed, coverage.caught], [continuityFixtures, [], 85]);
});

test('where the time goes (#3755): beside each failing window, the busiest CPUs and each loop, the baseline beside them; nothing before the run sampled it', () => {
  // A member page that waits 2500 ms once inside the failure window, and a host sampled every second.
  const slow = samples.map(sample => sample.at >= 3600 && sample.at < 3700 ? { ...sample, end: sample.at + 2500 } : sample);
  const window = { from: 3500, to: 6500 };
  const sampled = { ...evidence, journeys: { 'member page': slow },
    observations: { 'continuity: member page, slow candidate, after an acknowledged write': { check: 'continuity', args: [slow, window, { cadence: 100, blindLimit: 2000 }] } },
    load: { every: 1000, containers: { web: [[0, 0, 300], [1000, 200, 300], [3000, 400, 300], [4000, 1300, 310], [5000, 2200, 320]], db: [[0, 0, 80], [5000, 1000, 80]] },
      runner: { chromium: [[0, 0, null], [3000, 600, null], [4000, 2200, null]] }, loops: { A: [[4000, 1000, 1210, 1100, 300, 0.97]] }, probes: [[4000, 1000, 15, 12, 10, 0.3]] } };
  const verdicts = judgeAgain(sampled);
  assert.equal(verdicts['continuity: member page, slow candidate, after an acknowledged write'].verdict, 'fail');
  const rows = loadByWindow(sampled, verdicts);
  const failing = rows.find(found => found.window === 'slow candidate, after an acknowledged write');
  assert.deepEqual(failing.failed, ['member page 2500']);
  assert.deepEqual(failing.cpu.map(found => [found.name, found.share]), [['runner chromium', 1.6], ['web', 0.9], ['db', 0.2]]);
  assert.deepEqual(failing.loops.A, { reads: 1, most: 1210, p99: 1100, busy: 0.97 });
  assert.ok(rows.some(found => found.window === 'baseline (A alone, no update)' && found.failed.length === 0), 'the baseline is printed beside it');
  const report = reportTables(sampled);
  assert.match(report, /## Where the time goes: the host beside each failing window \(#3755\)/);
  assert.match(report, /\| slow candidate, after an acknowledged write \| member page 2500 \| runner chromium 1\.6 \(1\.6\); web 0\.9 \(0\.9\); db 0\.2 \(0\.2\) \| 1210 \/ 1100 \/ 0\.97 \| 15 \/ 12 \/ 0\.3 \|/);
  // A run from before #3755 sampled nothing: no section, never an empty one.
  assert.deepEqual(loadByWindow(evidence, judgeAgain(evidence)), []);
  assert.doesNotMatch(reportTables(evidence), /Where the time goes/);
  assert.match(reportTables({ ...evidence, placement: { where: 'same host' } }), /## Where the browser and probes ran \(#3755\)[\s\S]*\*\*Placement:\*\* same host/);
});

test('each slow request of a failed window is printed with the time at the gateway, each upstream and its owner read; one of a passing window or journey is not (#5355)', () => {
  const slow = samples.map(sample => sample.at >= 3600 && sample.at < 3700 ? { ...sample, end: sample.at + 2500 } : sample);
  const limits = { cadence: 100, blindLimit: 2000 };
  const upstreams = [{ to: 'candidate', connect: null, head: null, answered: 1100 }, { to: 'web', connect: 1, head: 1290, answered: 1300 }];
  const kept = { journey: 'member page', at: 3610, waited: 2500, status: 200, build: 'A', took: 2450, gateway: 50, upstreams, ownerReads: [{ after: 1160, status: 200, took: 900, gateway: 5, upstreams: [{ to: 'web', connect: 0, head: 890, answered: 895 }] }] };
  const failed = { ...evidence, journeys: { 'member page': slow, health: samples },
    observations: {
      'continuity: member page, slow candidate, after an acknowledged write': { check: 'continuity', args: [slow, { from: 3500, to: 6500 }, limits] },
      'continuity: member page, warm-up to recovery': { check: 'continuity', args: [slow, { from: 100, to: 3000 }, limits] },
    },
    slowRequests: [{ ...kept, at: 1000, waited: 1111 }, kept, { journey: 'member page', at: 3700, waited: 1200, status: null, build: null, missing: 'no answer named its request', ownerReads: [] }, { ...kept, journey: 'health', waited: 1333 }] };
  const verdicts = judgeAgain(failed);
  assert.equal(verdicts['continuity: member page, warm-up to recovery'].verdict, 'pass');
  const report = reportTables(failed);
  assert.ok(report.includes('| slow candidate, after an acknowledged write | member page | 3610 | 2500 | 200 | A | 50 | 50 | candidate – / – / 1100 → web 1 / 1290 / 1300 | +1160: 200, 900 (gateway itself 5; web 0 / 890 / 895) |'), report);
  assert.ok(report.includes('| slow candidate, after an acknowledged write | member page | 3700 | 1200 |  |  |  |  | missing: no answer named its request | none |'));
  assert.doesNotMatch(report, /\| 1111 \||\| 1333 \|/);
  // The lines kept beside the evidence change no verdict, and evidence without them has no section.
  assert.deepEqual(judgeAgain({ ...failed, slowRequests: undefined }), verdicts);
  assert.doesNotMatch(reportTables({ ...failed, slowRequests: undefined }), /slow request/);
});
