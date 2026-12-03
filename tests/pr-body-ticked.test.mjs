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
const run = body => {
  const env = { PATH: process.env.PATH };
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

test('a box quoted inside a fenced code block or an HTML comment, or brackets that are no box, pass', () => {
  assert.equal(run('Quoting the charter:\n\n```markdown\n- [ ] **Home.** <one of>\n```\n\n- [x] done\n').status, 0);
  assert.equal(run('~~~\n- [ ] quoted\n~~~\n').status, 0);
  assert.equal(run('A link [ ] in prose, and `- [ ]` inline.\n').status, 0);
  assert.equal(run('<!-- the template:\n- [ ] Entry added\n-->\n- [x] done\n').status, 0);
  assert.equal(run('<!-- one line --> \n- [ ] after the comment\n').status, 1);
});

// Fences and comments are read as CommonMark reads them, in one pass: a closing fence is the opener's character, at
// least as long, with nothing after it, and indented by at most three spaces; a comment opened inside a fence is code.
test('a fence closes only on its own kind of line, so a box inside stays quoted and a box after it is read', () => {
  assert.equal(run('```\n```js\n- [ ] quoted\n```\n').status, 0, 'an info string closes nothing');
  assert.equal(run('````\n```\n````\n- [ ] real\n').status, 1, 'a shorter run closes nothing');
  assert.equal(run('~~~\n```\n- [ ] quoted\n~~~\n').status, 0, 'the other character closes nothing');
  assert.equal(run('    ```\n- [ ] real\n').status, 1, 'four spaces is indented code, not a fence');
  assert.equal(run('```\n<!--\n```\n- [ ] real\n-->\n').status, 1, 'a comment opened inside a fence is code');
  assert.equal(run('> ~~~\n> example\n\n- [ ] real\n').status, 1, 'a fence in a blockquote ends with the quote');
  assert.equal(run('> ```\n> - [ ] quoted\n> ```\n').status, 0, 'a fence in a blockquote still quotes');
  assert.equal(run('Write `<!--` literally.\n\n- [ ] real\n').status, 1, 'a comment opener in a code span opens nothing');
});

test('a box in a blockquote is a box', () => {
  assert.equal(run('> - [ ] quoted task\n').status, 1);
  assert.equal(run('> > - [x] done\n').status, 0);
});

test('an empty or missing body passes: a push or a merge-queue group has no body to read', () => {
  assert.equal(run('').status, 0);
  assert.equal(run(undefined).status, 0);
});

test('check runs it on a pull request only, before the verdict, from the event body and with no new permission', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => s.run === 'node scripts/pr-body-ticked.mjs');
  assert.ok(step, 'check has the unticked-box step');
  assert.equal(step.if, "${{ github.event_name == 'pull_request' }}");
  assert.equal(step.env.PR_BODY, '${{ github.event.pull_request.body }}');
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  assert.equal(check.permissions['pull-requests'], undefined);
});
