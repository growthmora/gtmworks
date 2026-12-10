import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';

// #2407: a title or body edited alone runs no suite (scripts/ci-verdict.mjs), so `check` reads the commit's code result
// before it can pass: the newest suite result that is not skipped and not this run's own must be green, and a failed,
// cancelled or still-running one fails the edit. This is what stops an edit from turning a code failure green.
const script = resolve('scripts/pr-edit-code-result.mjs');
const run = checks => spawnSync(process.execPath, [script], {
  encoding: 'utf8',
  env: { PATH: process.env.PATH, RUN_ID: '99' },
  input: checks.map(check => JSON.stringify(check)).join('\n'),
});
const job = (id, name, status, conclusion) => ({ id, name, status, conclusion, details_url: `https://github.com/o/r/actions/runs/1/job/${id}` });
const own = (id, name, status, conclusion) => ({ id, name, status, conclusion, details_url: `https://github.com/o/r/actions/runs/99/job/${id}` });
const green = [
  own(1, 'changes', 'completed', 'success'),
  job(2, 'fast', 'completed', 'success'),
  job(3, 'integration (light)', 'completed', 'success'),
  job(4, 'database', 'completed', 'skipped'),
  own(5, 'integration', 'completed', 'skipped'),
];

test('a commit whose suites are green passes, and the edit\'s own check runs are no evidence', () => {
  const result = run(green);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /suites are green: fast, integration \(light\)/);
  // This run's own results are left out, so a run alone on the commit has no code result.
  const alone = run([own(1, 'changes', 'completed', 'success'), own(6, 'check', 'completed', 'success')]);
  assert.equal(alone.status, 1);
  assert.match(alone.stderr, /no finished code result/);
});

test('a failed, cancelled or still-running suite fails the edit and is named', () => {
  for (const [status, conclusion] of [
    ['completed', 'failure'],
    ['completed', 'cancelled'],
    ['in_progress', null],
  ]) {
    const result = run([...green, job(7, 'fast', status, conclusion)]);
    assert.equal(result.status, 1, `${status} ${conclusion}`);
    assert.match(result.stderr, new RegExp(`newest fast result is ${conclusion ?? status}`), `${status} ${conclusion}`);
  }
});

test('an edit run\'s skipped result never hides the code run\'s red, and a newer green re-run wins', () => {
  const red = [...green.filter(check => check.name !== 'fast'), job(2, 'fast', 'completed', 'failure')];
  assert.equal(run([...red, job(20, 'fast', 'completed', 'skipped')]).status, 1, 'a skipped edit run after the red');
  assert.equal(run([...red, job(20, 'fast', 'completed', 'success')]).status, 0, 'a re-run that is green');
  assert.equal(run([...green, job(20, 'fast', 'completed', 'failure')]).status, 1, 'a re-run that is red');
});

test('the code run\'s own text steps are no evidence, and neither are the jobs `check` does not judge', () => {
  // The code run whose title or body step failed, with green suites, is exactly what a text edit re-reads.
  assert.equal(run([...green, job(8, 'check', 'completed', 'failure')]).status, 0);
  // A cache-warming job, the flaky record, the profile size, the dispatcher's review and other workflows judge nothing.
  for (const [id, name] of [[9, 'supabase-images'], [10, 'flaky-record'], [11, 'install-measure'], [12, 'budgets'], [13, 'review'], [14, 'compare']]) {
    assert.equal(run([...green, job(id, name, 'completed', 'failure')]).status, 0, name);
  }
  // The install proof's areas, the integration matrix's legs and the repeated specs stage are judged one by one.
  assert.equal(run([...green, job(15, 'install-companies', 'completed', 'success')]).status, 0);
  assert.equal(run([...green, job(15, 'install-companies', 'completed', 'cancelled')]).status, 1);
  assert.equal(run([...green, job(16, 'integration (7)', 'in_progress', null)]).status, 1);
  assert.equal(run([...green, job(17, 'specs', 'completed', 'success')]).status, 0);
  assert.equal(run([...green, job(17, 'specs', 'completed', 'failure')]).status, 1);
});

test('check reads the commit\'s check runs on an edit alone, before the verdict, with checks read', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => s.run?.includes('node scripts/pr-edit-code-result.mjs'));
  assert.ok(step, 'check has the edit-alone code-result step');
  assert.equal(step.if, "${{ needs.changes.outputs.edit-only == 'true' }}");
  assert.equal(step.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.equal(step.env.RUN_ID, '${{ github.run_id }}');
  assert.match(step.run, /check-runs\?per_page=100&filter=all/);
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  assert.equal(check.permissions.checks, 'read');
});
