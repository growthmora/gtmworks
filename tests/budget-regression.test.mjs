import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { failures, logTail, regressionIssue } from '../scripts/budget-regression.mjs';
import { load } from 'js-yaml';

// When the navigation budgets fail on main, one issue labelled budget-regression names each budget that failed, the
// commit and the run (#224, #805). No pull request waits for it.
const spec = (title, ok, line = 1) =>
  ({ title, ok, line, tests: [{ results: [ok ? { status: 'passed' } : { status: 'failed', error: { message: 'Error: expect(received).toBeLessThan(expected)' } }] }] });
const report = { suites: [{ title: 'navigation.spec.ts', file: 'navigation.spec.ts', specs: [spec('home opens', true, 8)], suites: [
  { title: 'board', file: 'navigation.spec.ts', specs: [spec('board opens within its budget', false, 12)], suites: [] },
] }] };
const run = { sha: 'abc1234def', runUrl: 'https://github.com/o/r/actions/runs/1' };
function reportFile(t, contents) {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-budget-regression-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'measured.json');
  if (contents !== undefined) writeFileSync(file, contents);
  return file;
}
const cli = (file, ...flags) => execFileSync(process.execPath, [resolve('scripts/budget-regression.mjs'), ...flags, file, run.sha, run.runUrl], { encoding: 'utf8' });

test('every failed budget is named with its block, file and line, and a passed one is not', () => {
  assert.deepEqual(failures(report), ['board › board opens within its budget (navigation.spec.ts:12)']);
  assert.deepEqual(failures({ suites: [] }), []);
});

test('the issue names the failed budgets, the commit and the run', () => {
  const issue = regressionIssue({ ...run, budgets: ['board opens within its budget (navigation.spec.ts:12)'] });
  assert.equal(issue.title, 'The navigation budgets failed on main');
  assert.match(issue.body, /These budgets failed:\n- board opens within its budget \(navigation\.spec\.ts:12\)/);
  assert.match(issue.body, /abc1234def/);
  assert.match(issue.body, /actions\/runs\/1\b/);
});

// CodeRabbit's review of #3105 (#2927): the issue opens as `ready-for-agent`, so, as a full suite ticket, it carries an
// acceptance list and the Hermes charter (ADR 0044); a later failure's comment repeats neither.
test('the issue it opens carries an acceptance list and the Hermes charter; the comment of a later failure does not', t => {
  const issue = regressionIssue({ ...run, budgets: ['board opens within its budget (navigation.spec.ts:12)'] });
  assert.ok(issue.ticket.startsWith(issue.body), 'the ticket is the report, then its lists');
  assert.match(issue.ticket, /\n## Acceptance\n\n- \[ \] The navigation budgets pass again on `main`/);
  assert.match(issue.ticket, /## Hermes charter\n\nEvery gtmworks ticket carries these lines/);
  assert.doesNotMatch(issue.body, /## Hermes charter|## Acceptance/);
  const file = reportFile(t, JSON.stringify(report));
  assert.match(cli(file, '--ticket'), /## Hermes charter/);
  assert.doesNotMatch(cli(file), /## Hermes charter/);
  const step = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.budgets.steps.find(item => item.name === 'open or update the budget-regression issue').run;
  assert.match(step, /ticket=\$\(node scripts\/budget-regression\.mjs --ticket --log /);
  assert.match(step.split('\n').find(line => line.includes('gh issue create')), /--body "\$ticket"/, 'the issue opens with the ticket');
  assert.match(step.split('\n').find(line => line.includes('gh issue comment')), /--body "\$body"/, 'a later failure comments the report alone');
});

test('the command line reads the report and prints the title on its own when asked', t => {
  const file = reportFile(t, JSON.stringify(report));
  assert.match(cli(file), /These budgets failed:\n- board › board opens within its budget \(navigation\.spec\.ts:12\)/);
  assert.equal(cli(file, '--title').trim(), 'The navigation budgets failed on main');
});

test('a report with no failed budget says the run failed around the tests', t => {
  assert.match(cli(reportFile(t, JSON.stringify({ suites: [] }))), /Every budget measured passed: the run failed around the tests/);
});

test('a run that wrote no report, or one that cannot be read, still prints the issue', t => {
  for (const file of [reportFile(t), reportFile(t, '{not json')]) {
    const body = cli(file);
    assert.match(body, /No budget was measured: the run failed before the tests wrote their report/);
    assert.match(body, /actions\/runs\/1\b/);
  }
});

// The run of 2026-12-01 (#1223) stopped when the stack refused a migration version two pull requests had both taken; the
// issue said only "Read the run". Its own output's last lines now go with it.
const stackLog = ['\u001b[36mApplying migration 20270527000000_invite_link_unused_account.sql...\u001b[0m',
  ...Array.from({ length: 30 }, (_, n) => `Applying migration ${n}.sql...`),
  'ERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505)',
  'Key (version)=(20270527000000) already exists.', 'browser test lane 0 did not start', ''].join('\n');

test('the end of the run\'s output is kept without its colours, and an empty or missing one is nothing', () => {
  const tail = logTail(stackLog);
  assert.equal(tail.length, 20);
  assert.equal(tail.at(-1), 'browser test lane 0 did not start');
  assert.ok(tail.includes('Key (version)=(20270527000000) already exists.'));
  assert.deepEqual(logTail(''), []);
  assert.deepEqual(logTail(undefined), []);
  assert.equal(logTail('\u001b[36mlane up\u001b[0m')[0], 'lane up');
});

test('a run that measured no failed budget quotes how its output ended, so nobody has to open the run', t => {
  const log = reportFile(t, stackLog).replace(/measured\.json$/, 'budgets.log');
  writeFileSync(log, stackLog);
  for (const file of [reportFile(t), reportFile(t, JSON.stringify({ suites: [] }))]) {
    const body = cli(file, '--log', log);
    assert.match(body, /The run's output ended with:\n\n```\n[^]*Key \(version\)=\(20270527000000\) already exists\.\nbrowser test lane 0 did not start\n```/);
    assert.doesNotMatch(body, /Read the run/);
  }
  assert.doesNotMatch(cli(reportFile(t, JSON.stringify(report)), '--log', log), /output ended with/);
  assert.match(cli(reportFile(t), '--log', join(tmpdir(), 'gtmworks-no-such-budgets.log')), /Read the run/);
});

test('the budgets job keeps its output for the issue, and a green run on main closes the open issue', () => {
  const steps = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.budgets.steps;
  const step = name => steps.find(s => s.name === name);
  const budgets = step('navigation budgets').run;
  assert.match(budgets, /pipefail/, "tee alone would hide ci.sh's failure");
  assert.match(budgets, /\.\/ci\.sh budgets 2>&1 \| tee "\$RUNNER_TEMP\/budgets\.log"/);
  assert.match(step('open or update the budget-regression issue').run, /--log "\$RUNNER_TEMP\/budgets\.log"/);
  const close = step('close the budget-regression issue');
  // It runs in `Full suite after merge` (#2800): its push to main, its nightly run and its run by hand on main.
  const main = "(github.event_name == 'push' || github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.full && github.ref == 'refs/heads/main'))";
  assert.equal(close.if, `\${{ success() && ${main} }}`);
  assert.equal(step('open or update the budget-regression issue').if, `\${{ failure() && ${main} }}`);
  assert.match(close.run, /gh issue close "\$issue" -R "\$GITHUB_REPOSITORY" --comment/);
});
