import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

// #2544: a flaky issue closed as completed by a person is reopened for a 7-day watch, by `.github/workflows/flaky-watch.yml`.
// The job's own condition is evaluated here on real payloads, and its one step is run with a recording `gh` in place of
// GitHub, so the skip rules and the calls it makes are proved without a live issue (an `issues` workflow runs from
// the default branch, so the live run follows the merge).
const workflow = load(readFileSync('.github/workflows/flaky-watch.yml', 'utf8'));
const job = workflow.jobs.watch;
const step = job.steps[0];

const event = ({ labels = ['flaky', 'needs-info', 'ready-for-agent'], reason = 'completed', sender = 'omar' } = {}) => ({
  action: 'closed',
  sender: { login: sender },
  issue: { number: 2178, state: 'closed', state_reason: reason, closed_at: '2026-12-11T10:00:00Z', labels: labels.map(name => ({ name })) },
});

// The only expression syntax the condition uses: `contains(<labels>, 'x')`, `==` and `!=` on payload fields, `&&`.
const runs = payload => {
  const source = job.if.replace(/^\$\{\{\s*|\s*\}\}$/g, '').replace('github.event.issue.labels.*.name', 'github.event.issue.labels.map(label => label.name)');
  return new Function('github', 'contains', `return ${source};`)({ event: payload }, (list, item) => list.includes(item));
};

test('the job runs for a flaky issue a person closed as completed', () => {
  assert.equal(runs(event()), true);
  assert.equal(runs(event({ sender: 'a-contributor', labels: ['flaky'] })), true);
});

test('a close as a duplicate or as not planned, an issue with no flaky label, and the sweep\'s own close are skipped', () => {
  assert.equal(runs(event({ reason: 'duplicate' })), false);
  assert.equal(runs(event({ reason: 'not_planned' })), false);
  assert.equal(runs(event({ labels: ['bug', 'needs-info'] })), false);
  assert.equal(runs(event({ sender: 'github-actions[bot]' })), false, 'the 7-day sweep closes as github-actions[bot] and stays closed');
});

// The step with a `gh` that records each call as one line of JSON and a payload file, as GitHub gives the job.
const runStep = (t, payload) => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-flaky-watch-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const eventFile = join(folder, 'event.json');
  const calls = join(folder, 'calls.jsonl');
  writeFileSync(eventFile, JSON.stringify(payload));
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'bin', 'gh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$(jq -cn '$ARGS.positional' --args -- "$@")" >> "$CALLS"\n`);
  chmodSync(join(folder, 'bin', 'gh'), 0o755);
  const result = spawnSync('bash', ['-c', step.run], {
    encoding: 'utf8',
    env: { PATH: `${join(folder, 'bin')}:${process.env.PATH}`, CALLS: calls, GITHUB_EVENT_PATH: eventFile, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 'x' },
  });
  const made = readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  return { result, made };
};

test('the step reopens the issue with needs-info and without a ready or triage label, then adds one comment, and reads nothing', t => {
  const { result, made } = runStep(t, event({ labels: ['flaky', 'needs-triage', 'ready-for-agent', 'ready-for-human', 'priority:p1'] }));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(made.length, 2, 'one reopen and label change, one comment: no read');
  const [reopen, comment] = made;
  assert.deepEqual(reopen.slice(0, 3), ['api', '--method', 'PATCH']);
  assert.equal(reopen[3], 'repos/o/r/issues/2178');
  assert.ok(reopen.includes('state=open'));
  assert.deepEqual(reopen.filter(arg => arg.startsWith('labels[]=')).sort(), ['labels[]=flaky', 'labels[]=needs-info'], 'a priority marks work a fix\'s close has ended, and would keep the sweep off');
  assert.equal(comment[1], 'repos/o/r/issues/2178/comments');
  const body = comment.find(arg => arg.startsWith('body='));
  assert.match(body, /`omar` closed this as completed at 2026-12-11T10:00:00Z/);
  assert.match(body, /watched for 7 days/);
  assert.match(body, /#2398/);
  assert.match(body, /did not hold/);
  assert.match(body, /priority \(`priority:p1`\) is removed/);
});

test('a reopened issue loses every priority label, and the comment names none when it held none (Hermes, #2544)', t => {
  const both = runStep(t, event({ labels: ['flaky', 'priority:p0', 'priority:p2', 'needs-info'] }));
  assert.deepEqual(both.made[0].filter(arg => arg.startsWith('labels[]=')), ['labels[]=flaky', 'labels[]=needs-info']);
  assert.match(both.made[1].find(arg => arg.startsWith('body=')), /priority \(`priority:p0`, `priority:p2`\) is removed/);
  const none = runStep(t, event({ labels: ['flaky'] }));
  assert.doesNotMatch(none.made[1].find(arg => arg.startsWith('body=')), /priority/);
});

test('an issue that already holds needs-info keeps it once', t => {
  const { result, made } = runStep(t, event({ labels: ['flaky', 'needs-info'] }));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(made[0].filter(arg => arg.startsWith('labels[]=')), ['labels[]=flaky', 'labels[]=needs-info']);
});

test('the workflow asks for the issues permission alone, runs one step and checks nothing out', () => {
  assert.deepEqual(workflow.permissions, { issues: 'write' });
  assert.deepEqual(workflow.on, { issues: { types: ['closed'] } });
  assert.equal(job.steps.length, 1, 'no checkout and no other step; the step\'s two calls are asserted above');
});
