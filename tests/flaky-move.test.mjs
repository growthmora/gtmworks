import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { LEDGER_LABEL, entriesOf, uniqueEntries } from '../scripts/flaky-ledger.mjs';
import { issueRecordings, movePlan } from '../scripts/flaky-move.mjs';
import { countsFrom, issuePlans, ledgerEntries } from '../scripts/flaky-record.mjs';
import { fakeGitHub } from './fake-github.mjs';

// #2902: the open flaky issues of before the ledger move to it once. Each open `flaky` issue nobody holds has its recordings
// of the last 14 days written to the ledger and closes as not planned with one comment; one whose test is then due moves to
// `ready-for-agent`; a second run changes nothing. The command runs with a stand-in `gh` (tests/fake-github.mjs).
const DAY = 24 * 60 * 60 * 1000;
const ago = days => new Date(Date.now() - days * DAY).toISOString();
const recording = (run, daysAgo, failure = 'Error: boom') => ({
  body: `Passed only on its retry at abc${run} ([run](https://github.com/o/r/actions/runs/${run})):\n\n- shard 3: \`${failure}\`\n- shard 5: \`${failure}\``,
  created_at: ago(daysAgo),
});
const flakyIssue = (number, labels, comments, extra = {}) => ({ number, title: `Flaky browser test: a.spec.ts › test ${number}`, body: '`a.spec.ts:1` failed.\n\nShape: unknown', labels: ['flaky', ...labels], comments, ...extra });

test('an issue\'s recordings of the last 14 days are read from the recorder\'s comments, each keyed by its run and test as the recorder keys it', () => {
  const issue = { number: 7, title: 'Flaky browser test: x' };
  const now = Date.now();
  const comments = [
    { id: 1, ...recording(1, 20) },
    { id: 2, ...recording(2, 3) },
    { id: 3, body: 'A person\'s note: Passed only on its retry at a ([run](u)):', created_at: ago(1) },
    { id: 4, ...recording(4, 0.5) },
  ];
  const found = issueRecordings(issue, comments, now);
  assert.deepEqual(found.map(entry => entry.key), ['https://github.com/o/r/actions/runs/2 Flaky browser test: x', 'https://github.com/o/r/actions/runs/4 Flaky browser test: x']);
  assert.deepEqual(found[0].shards, [{ shard: '3', failure: 'Error: boom' }, { shard: '5', failure: 'Error: boom' }]);
  assert.equal(found[0].run, 'https://github.com/o/r/actions/runs/2');
  assert.equal(found[0].title, 'Flaky browser test: x');
  assert.equal(found[0].from, 7);
  // A run the new recorder already wrote to the ledger before the move is the same recording, counted once.
  const [record] = ledgerEntries([{ name: 'x', where: 'a:1', shards: [] }], { sha: 'abc2', runUrl: 'https://github.com/o/r/actions/runs/2', at: now });
  assert.equal(record.key, found[0].key);
  assert.deepEqual(movePlan({ issues: [], ledger: [record], moved: found, now }).write.map(entry => entry.run.split('/').pop()), ['4']);
});

test('the plan closes each open issue nobody holds, readies one the ledger shows due, and leaves a held or closed one', () => {
  const now = Date.now();
  const entry = (title, daysAgo, n) => ({ key: `k${n}`, title, at: now - daysAgo * DAY, sha: 's', run: 'r', shards: [] });
  const issues = [
    { number: 1, title: 'Flaky browser test: one', state: 'open', labels: ['flaky', 'needs-info'] },
    { number: 2, title: 'Flaky browser test: due', state: 'open', labels: ['flaky', 'needs-triage'] },
    { number: 3, title: 'Flaky browser test: held', state: 'open', labels: ['flaky', 'ready-for-agent'] },
    { number: 4, title: 'Flaky browser test: p1', state: 'open', labels: ['flaky', 'priority:p1'] },
    { number: 5, title: 'Flaky browser test: human', state: 'open', labels: ['flaky', 'ready-for-human'] },
    { number: 6, title: 'Flaky browser test: closed', state: 'closed', state_reason: 'completed', closed_at: new Date(now - 30 * DAY).toISOString(), labels: ['flaky'] },
  ];
  const moved = [entry('Flaky browser test: one', 2, 1), entry('Flaky browser test: due', 2, 2), entry('Flaky browser test: due', 1, 3)];
  const ledger = [entry('Flaky browser test: due', 0.5, 4)];
  const plan = movePlan({ issues, ledger, moved, now });
  assert.deepEqual(plan.close.map(issue => issue.number), [1]);
  assert.deepEqual(plan.ready.map(item => item.issue.number), [2]);
  assert.equal(plan.ready[0].plan.recordings.length, 3);
  assert.deepEqual(plan.write.map(entry => entry.key), ['k1', 'k2', 'k3']);
  assert.deepEqual(movePlan({ issues, ledger: [...ledger, ...moved], moved, now }).write, [], 'a recording the ledger holds is not written again');
});

const run = (github, env = {}) => spawnSync(process.execPath, [resolve('scripts/flaky-move.mjs')], { encoding: 'utf8', env: { ...process.env, ...github.env, ...env } });

test('move: closes each open flaky issue nobody holds as not planned with one comment, its recordings in the ledger; readies a due one; a second run changes nothing', t => {
  const github = fakeGitHub(t, { issues: [
    flakyIssue(101, ['needs-info'], [recording(1, 2), recording(2, 20)]),
    flakyIssue(102, ['needs-triage'], [recording(3, 3), recording(4, 2), recording(5, 1)]),
    flakyIssue(103, ['needs-info', 'ready-for-agent'], [recording(6, 1)]),
    flakyIssue(104, ['needs-info', 'priority:p2'], [recording(7, 1)]),
    flakyIssue(105, ['needs-info'], [], { body: 'reopened for a watch\n\nFix closed: 2026-12-01T00:00:00Z' }),
    flakyIssue(106, [], [recording(8, 1)], { state: 'closed', state_reason: 'completed', closed_at: ago(9) }),
  ] });
  const first = run(github);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const ledgers = github.state().issues.filter(issue => issue.labels.includes(LEDGER_LABEL));
  assert.equal(ledgers.length, 1);
  assert.equal(ledgers[0].state, 'closed');
  const written = uniqueEntries(ledgers[0].comments.flatMap(comment => entriesOf(comment.body)));
  assert.deepEqual(written.map(entry => [entry.from, entry.run.split('/').pop()]).sort(), [[101, '1'], [102, '3'], [102, '4'], [102, '5']], 'the last 14 days of each issue nobody holds');
  for (const number of [101, 105]) {
    const issue = github.issue(number);
    assert.equal(issue.state, 'closed', `#${number}`);
    assert.equal(issue.state_reason, 'not_planned', 'no watch or shape count reads it as a fix');
    assert.equal(issue.comments.filter(comment => comment.body.includes('flaky test ledger')).length, 1, 'one comment');
    assert.match(issue.comments.at(-1).body, new RegExp(`#${ledgers[0].number}\\b`), 'it says where its recordings went');
    assert.equal(countsFrom(issue), -Infinity, 'the recordings it moved still count');
  }
  assert.match(github.issue(101).comments.at(-1).body, /1 recording of the last 14 days was written/);
  const due = github.issue(102);
  assert.equal(due.state, 'open');
  assert.deepEqual(due.labels.sort(), ['flaky', 'ready-for-agent']);
  assert.match(due.comments.at(-1).body, /3 times within 7 days/);
  for (const number of [103, 104]) assert.equal(github.issue(number).comments.length, 1, `#${number} someone holds is left alone`);
  assert.equal(github.issue(106).comments.length, 1, 'a closed issue is not moved');

  const before = JSON.stringify(github.state());
  const calls = github.calls().length;
  const second = run(github);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(JSON.stringify(github.state()), before, 'a second run changes nothing');
  assert.ok(github.calls().slice(calls).every(call => call.includes('GET') || !call.includes('--method')), 'and writes nothing');
  assert.match(second.stdout, /Moved 0 open flaky issues/);
});

test('move: a run stopped after the ledger is written writes no recording twice and comments once when run again', t => {
  const github = fakeGitHub(t, { issues: [flakyIssue(101, ['needs-info'], [recording(1, 2)])] });
  const stopped = run(github, { FAKE_GH_FAIL: 'issues/101 [\\s\\S]*state_reason=not_planned' });
  assert.notEqual(stopped.status, 0);
  const again = run(github);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  const ledger = github.state().issues.find(issue => issue.labels.includes(LEDGER_LABEL));
  assert.equal(ledger.comments.flatMap(comment => entriesOf(comment.body)).length, 1, 'written once');
  assert.equal(github.issue(101).state, 'closed');
  assert.equal(github.issue(101).comments.filter(comment => comment.body.includes('flaky test ledger')).length, 1, 'commented once');
});

test('after the move, a moved issue\'s test that passes on its retry again reopens that same issue once due', () => {
  const now = Date.now();
  const closedAt = new Date(now - 1000).toISOString();
  const moved = { number: 101, title: 'Flaky browser test: a', body: 'x\n\n<!-- flaky-ledger-moved: ' + new Date(Math.floor((now - 2000) / 1000) * 1000).toISOString() + ' -->', state: 'closed', state_reason: 'not_planned', closed_at: closedAt, labels: ['flaky'] };
  const entry = (daysAgo, n) => ({ key: `k${n}`, title: 'Flaky browser test: a', at: now - daysAgo * DAY, sha: 's', run: 'r', shards: [] });
  assert.deepEqual(issuePlans({ entries: [entry(3, 1), entry(2, 2)], issues: [moved], now }), []);
  assert.deepEqual(issuePlans({ entries: [entry(3, 1), entry(2, 2), entry(0, 3)], issues: [moved], now }).map(plan => [plan.action, plan.issue]), [['reopen', 101]]);
});

test('the workflow runs once when it lands on main and on demand, one at a time, and writes issues only', () => {
  const workflow = load(readFileSync('.github/workflows/flaky-move.yml', 'utf8'));
  assert.deepEqual(workflow.on.push, { branches: ['main'], paths: ['.github/workflows/flaky-move.yml', 'scripts/flaky-move.mjs'] });
  assert.ok('workflow_dispatch' in workflow.on);
  assert.deepEqual(workflow.permissions, { contents: 'read', issues: 'write' });
  assert.equal(workflow.concurrency.group, 'flaky-move');
  assert.equal(workflow.jobs.move.steps.at(-1).run, 'node scripts/flaky-move.mjs');
});
