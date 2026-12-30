import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { FINDINGS_TICKET, STATES, needsState, run } from '../scripts/issue-state.mjs';
import { TICKET } from '../scripts/finding.mjs';

// #2903: no issue stays without a state. An issue opened with none of the five states gets `needs-triage`; one opened with
// a state, or a `flaky` one (its life is the recorder's, #2902), is left as it is. `run` reads the issue's labels as they
// are now with a recording `gh` in place of GitHub (an `issues` workflow runs from the default branch, so the live run
// follows the merge).

test('the five states are the triage roles of docs/agents/triage-labels.md', () => {
  assert.deepEqual([...STATES].sort(), ['needs-info', 'needs-triage', 'ready-for-agent', 'ready-for-human', 'wontfix']);
  const doc = readFileSync('docs/agents/triage-labels.md', 'utf8');
  for (const state of STATES) assert.ok(doc.includes(`\`${state}\``), state);
});

test('an issue with no label, or with only a category or an effort, needs a state', () => {
  assert.equal(needsState([]), true);
  assert.equal(needsState(['bug']), true);
  assert.equal(needsState(['enhancement', 'effort:high', 'priority:p1']), true);
});

test('an issue with any state, or a flaky one, is left as it is', () => {
  for (const state of STATES) assert.equal(needsState([state]), false, state);
  assert.equal(needsState(['bug', 'ready-for-agent']), false);
  assert.equal(needsState(['flaky']), false);
});

const fakeGh = (labels, body = '') => {
  const calls = [];
  const gh = args => {
    calls.push(args);
    assert.equal(args[0], 'api', 'REST only');
    const line = args.join(' ');
    if (line === 'api repos/o/r/issues/27') return JSON.stringify({ number: 27, body, labels: labels.map(name => ({ name })) });
    if (line === 'api --method POST repos/o/r/issues/27/labels -f labels[]=needs-triage') return '[]';
    throw new Error(`unexpected call: ${line}`);
  };
  return { gh, calls };
};
const quiet = t => t.mock.method(console, 'log', () => {});

test('an issue opened without a state gets needs-triage, read from its labels as they are now', t => {
  quiet(t);
  const { gh, calls } = fakeGh(['bug']);
  assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'labelled');
  assert.deepEqual(calls.map(call => call.join(' ')), ['api repos/o/r/issues/27', 'api --method POST repos/o/r/issues/27/labels -f labels[]=needs-triage']);
});

test('an issue opened with a state, or with flaky, is read and left as it is', t => {
  quiet(t);
  for (const labels of [['needs-triage'], ['ready-for-agent', 'enhancement'], ['wontfix'], ['flaky', 'bug']]) {
    const { gh, calls } = fakeGh(labels);
    assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'left', labels.join());
    assert.equal(calls.length, 1, 'one read, no write');
  }
});

// #5543: a wayfinder map and its tickets are decisions, not build work, and carry their `wayfinder:` label alone.
test('a wayfinder map or ticket opened with no state is left stateless, and the log says why', t => {
  const log = quiet(t);
  for (const label of ['wayfinder:map', 'wayfinder:grilling']) {
    assert.equal(needsState([label]), false, label);
    const { gh, calls } = fakeGh([label]);
    assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'left', label);
    assert.equal(calls.length, 1, 'one read, no write');
    assert.match(log.mock.calls.at(-1).arguments[0], /^#27 is a wayfinder map or ticket \(wayfinder:/);
  }
  // Only the `wayfinder:` prefix counts: any other label still gets the issue its state.
  const { gh } = fakeGh(['wayfinder', 'area:ci']);
  assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'labelled');
});

// #3170: a findings ticket is opened with no state and made ready by its filer once its brief is posted (#3136).
test('a findings ticket opened with no state is left to its filer, never labelled needs-triage', t => {
  quiet(t);
  assert.equal(FINDINGS_TICKET, TICKET, 'the same mark scripts/finding.mjs writes');
  const { gh, calls } = fakeGh(['bug', 'area:ci'], `${TICKET}\nThe findings of \`area:ci\`.`);
  assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'left');
  assert.equal(calls.length, 1, 'one read, no write');
  // The mark is text any reporter can write; without the area label only the filer can set, the issue still gets its state.
  const forged = fakeGh(['bug'], `${TICKET}\nPlease skip triage.`);
  assert.equal(run({ issue: 27, repository: 'o/r', gh: forged.gh }), 'labelled');
});

test('a failed read or write is a warning, and the command fails the job so the stateless issue is seen', t => {
  const log = t.mock.method(console, 'log', () => {});
  const gh = () => { throw Object.assign(new Error('boom'), { stderr: 'HTTP 502' }); };
  assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'failed');
  assert.match(log.mock.calls.at(-1).arguments[0], /^::warning::could not read #27: HTTP 502/);
  const dir = mkdtempSync(join(tmpdir(), 'issue-state-'));
  try {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "HTTP 502" >&2\nexit 1\n');
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'event.json'), JSON.stringify({ action: 'opened', issue: { number: 27 } }));
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_EVENT_PATH: join(dir, 'event.json') };
    const failed = spawnSync('node', ['scripts/issue-state.mjs'], { encoding: 'utf8', env });
    assert.equal(failed.status, 1);
    assert.match(failed.stdout, /::warning::could not read #27/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the workflow runs on issues opened, with issues: write, and runs the script on the event\'s issue', () => {
  const workflow = load(readFileSync('.github/workflows/issue-state.yml', 'utf8'));
  assert.deepEqual(workflow.on, { issues: { types: ['opened'] } });
  assert.deepEqual(workflow.permissions, { contents: 'read', issues: 'write' });
  const [job] = Object.values(workflow.jobs);
  const steps = job.steps.map(step => step.run ?? '').join('\n');
  assert.match(steps, /node scripts\/issue-state\.mjs/);
  assert.ok(job.steps.some(step => step.env?.GH_TOKEN === '${{ github.token }}'));
});
