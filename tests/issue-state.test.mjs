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

const fakeGh = (labels, body = '', author = { author_association: 'OWNER', user: { type: 'User' } }) => {
  const calls = [];
  const gh = args => {
    calls.push(args);
    assert.equal(args[0], 'api', 'REST only');
    const line = args.join(' ');
    if (line === 'api repos/o/r/issues/27') return JSON.stringify({ number: 27, body, ...author, labels: labels.map(name => ({ name })) });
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

// #3179 (CodeRabbit's review of #3170): scripts/finding.mjs opens a findings ticket with no state and gives it
// `ready-for-agent` once its brief is posted. This workflow, started by the session's own token, could read the ticket in
// between and give it a second state, and the finder would never write to it again; the ticket's filer gives its state.
test('a findings ticket opened with no state is read once and left, never labelled needs-triage', t => {
  quiet(t);
  assert.equal(FINDINGS_TICKET, TICKET, 'the mark is the one finding.mjs writes');
  const { gh, calls } = fakeGh(['area:ci', 'enhancement'], `${TICKET}\nThe findings of \`area:ci\` ready to build`);
  assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'left');
  assert.deepEqual(calls.map(call => call.join(' ')), ['api repos/o/r/issues/27']);
  const bot = fakeGh([], TICKET, { author_association: 'NONE', user: { type: 'Bot' } });
  assert.equal(run({ issue: 27, repository: 'o/r', gh: bot.gh }), 'left', 'a workflow\'s bot files one too');
});

// CodeRabbit's reviews of #3188: the mark is text anyone can write into an issue, so only the repository's owner, whose
// token a session files with, or a workflow's bot takes the triage label off an issue.
test('an issue anyone but the owner or a bot opened with the findings-ticket mark still gets needs-triage', t => {
  quiet(t);
  // A member or a collaborator may hold read access alone.
  for (const author_association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'MEMBER', 'COLLABORATOR']) {
    const { gh } = fakeGh([], TICKET, { author_association, user: { type: 'User' } });
    assert.equal(run({ issue: 27, repository: 'o/r', gh }), 'labelled', author_association);
  }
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
