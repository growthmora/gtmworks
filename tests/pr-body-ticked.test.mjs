import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';

// #1332: a pull request is opened only when every line of its ticket's acceptance list, the Hermes charter's four
// included, is ticked in its body. One step of the required `check` fails a pull request whose body holds an unticked
// box (`- [ ]`); it reads the pull request's body only, with no model.
const script = resolve('scripts/pr-body-ticked.mjs');
const run = (body, repository) => {
  const env = { PATH: process.env.PATH };
  if (repository) env.GITHUB_REPOSITORY = repository;
  if (body !== undefined) env.PR_BODY = body;
  return spawnSync(process.execPath, [script], { encoding: 'utf8', env });
};

test('a body whose every box is ticked passes', () => {
  assert.equal(run('Closes #1\n\n- [x] **Home.** About people: a test\n- [X] No second copy: tests/a.test.mjs:4\n').status, 0);
});

test('a body with one unticked box fails and names its line', () => {
  const result = run('Closes #1\n\n- [x] done: a test\n- [ ] Hermes\'s own code and image are not changed\n');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /- \[ \] Hermes's own code and image are not changed/);
});

test('an unticked box is caught whatever its list marker or indent', () => {
  for (const line of ['* [ ] a', '+ [ ] a', '  - [ ] nested', '1. [ ] numbered', '2) [ ] numbered']) {
    assert.equal(run(`- [x] b\n${line}\n`).status, 1, line);
  }
});

test('a box quoted inside a fenced code block, or brackets that are no box, pass', () => {
  assert.equal(run('Quoting the charter:\n\n```markdown\n- [ ] **Home.** <one of>\n```\n\n- [x] done\n').status, 0);
  assert.equal(run('~~~\n- [ ] quoted\n~~~\n').status, 0);
  assert.equal(run('A link [ ] in prose, and `- [ ]` inline.\n').status, 0);
});

// Fences are read as CommonMark reads them: a closing fence is the opener's character, at least as long, with nothing
// after it, and indented by at most three spaces; a fence in a blockquote ends with the quote.
test('a fence closes only on its own kind of line, so a box inside stays quoted and a box after it is read', () => {
  assert.equal(run('```\n```js\n- [ ] quoted\n```\n').status, 0, 'an info string closes nothing');
  assert.equal(run('````\n```\n````\n- [ ] real\n').status, 1, 'a shorter run closes nothing');
  assert.equal(run('~~~\n```\n- [ ] quoted\n~~~\n').status, 0, 'the other character closes nothing');
  assert.equal(run('    ```\n- [ ] real\n').status, 1, 'four spaces is indented code, not a fence');
  assert.equal(run('```echo `date` ```\n\n- [ ] real\n').status, 1, 'a backtick run with a backtick after it is inline code');
  assert.equal(run('~~~ a `tilde` info\n- [ ] quoted\n~~~\n').status, 0, 'a tilde fence may carry backticks');
  assert.equal(run('> ~~~\n> example\n\n- [ ] real\n').status, 1, 'a fence in a blockquote ends with the quote');
  assert.equal(run('> ```\n> - [ ] quoted\n> ```\n').status, 0, 'a fence in a blockquote still quotes');
});

// An HTML comment is no exemption: a box in one fails, so no comment marker, however placed, hides a real box after it.
// A comment-only box costs one edit to delete; a hidden one would let an unticked line through.
test('a box in a blockquote or an HTML comment is a box, and no comment hides one after it', () => {
  assert.equal(run('<!-- the template:\n- [ ] Entry added\n-->\n').status, 1);
  assert.equal(run('Write `<!--\n` literally.\n- [ ] real\n').status, 1);
  assert.equal(run('<!-- ` --> `note`\n- [ ] real\n').status, 1);
  assert.equal(run('<!-- open\n- [x] done\n-->\n').status, 0);
  assert.equal(run('> - [ ] quoted task\n').status, 1);
  assert.equal(run('> > - [x] done\n').status, 0);
});

// #3130 (Omar's decision 0194): a line of a findings ticket the building session judges wrong is answered on the ticket,
// and the body leaves it unticked with that answer's link.
test('an unticked line passes only with the link to a comment on an issue the body closes', () => {
  const answer = 'https://github.com/o/r/issues/3012#issuecomment-345';
  const ok = `Closes #3012\n\n- [x] A fixed line: tests/a.test.mjs:3\n- [ ] The key field blurs — from PR #3001: judged wrong, answered at ${answer}\n`;
  assert.equal(run(ok, 'o/r').status, 0);
  assert.equal(run(ok).status, 0, 'outside a workflow, the repository is not checked');
  for (const closing of ['Fixes #3012', 'resolves: #3012', 'Closes o/r#3012', 'Closes https://github.com/o/r/issues/3012']) {
    assert.equal(run(ok.replace('Closes #3012', closing), 'o/r').status, 0, closing);
  }
  const refused = [
    ['no link', 'Closes #3012\n- [ ] A line judged wrong, with no link\n'],
    ['the issue, not a comment on it', 'Closes #3012\n- [ ] A — from B, judged wrong: https://github.com/o/r/issues/3012\n'],
    ['a comment on an issue the body does not close', `Closes #3013\n- [ ] A — from B, judged wrong: ${answer}\n`],
    ['a body that only mentions the issue', `See #3012\n- [ ] A — from B, judged wrong: ${answer}\n`],
    ['a charter line, which is no findings line', `Closes #3012\n- [ ] **Home.** Each line names its own Home: ${answer}\n`],
    ['an ordinary acceptance line', `Closes #3012\n- [ ] A unit test of each case: ${answer}\n`],
    ['a comment in another repository', 'Closes #3012\n- [ ] A — from B, judged wrong: https://github.com/x/y/issues/3012#issuecomment-1\n'],
    ['the issue of another repository closed', `Closes x/y#3012\n- [ ] A — from B, judged wrong: ${answer}\n`],
  ];
  for (const [why, body] of refused) {
    const result = run(body, 'o/r');
    assert.equal(result.status, 1, why);
    assert.match(result.stderr, /- \[ \] /, why);
  }
});

test('an empty or missing body passes: a push or a merge-queue group has no body to read', () => {
  assert.equal(run('').status, 0);
  assert.equal(run(undefined).status, 0);
});

test('check runs it on a pull request only, before the verdict, from the event body and with no new permission', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => s.run === 'node scripts/pr-body-ticked.mjs');
  assert.ok(step, 'check has the unticked-box step');
  assert.equal(step.if, "${{ github.event_name == 'pull_request' && steps.superseded.outputs.by == '' }}", 'skipped on a run a newer one superseded (#2867)');
  assert.equal(step.env.PR_BODY, '${{ github.event.pull_request.body }}');
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  assert.equal(check.permissions['pull-requests'], undefined);
});
