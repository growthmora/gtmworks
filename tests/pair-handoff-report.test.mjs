import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { percentile, reportTables, savedByJourney, usableContent } from '../scripts/pair-handoff-report.mjs';
import { fixtureCoverage, judgeAgain, overall } from '../scripts/pair-handoff-verdict.mjs';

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

test('the rerun posted on #3652 is judged again to its report\'s verdict, and the report\'s tables are its evidence\'s own', () => {
  const rerun = JSON.parse(readFileSync('docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json', 'utf8'));
  const verdicts = judgeAgain(rerun);
  const count = (/** @type {string} */ verdict) => Object.values(verdicts).filter(judged => judged.verdict === verdict).length;
  assert.equal(overall(verdicts), 'no-go');
  assert.deepEqual([count('pass'), count('fail'), count('inconclusive')], [271, 8, 2]);
  assert.equal(rerun.revision, '31ec5ff93285e803e1d5ce66bb10aac1736e4b7a');
  const coverage = fixtureCoverage(rerun);
  assert.equal(coverage.complete, true);
  const report = readFileSync('docs/measurements/pair-handoff-rerun.md', 'utf8');
  assert.ok(report.endsWith(`${reportTables(rerun).trimEnd()}\n`), 'the report ends with the tables its evidence draws');
  assert.match(report, /271 pass, 8 fail, 2 inconclusive/);
});
