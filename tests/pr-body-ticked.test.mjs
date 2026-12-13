import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

// #1332: a pull request is opened only when every line of its ticket's acceptance list, the Hermes charter's four
// included, is ticked in its body. One step of the required `check` fails a pull request whose body holds an unticked
// box (`- [ ]`); it reads the pull request's body only, with no model.
const script = resolve('scripts/pr-body-ticked.mjs');
// A stand-in `gh` on PATH (#3136): it answers `gh api <path>` from a map of REST paths to what GitHub returns, fails any
// other path as GitHub's 404 does, and records each call.
const standIn = github => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-body-ticked-'));
  writeFileSync(join(dir, 'github.json'), JSON.stringify(github));
  writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(dir, 'calls.log'))}, args.join(' ') + '\\n');
const github = JSON.parse(fs.readFileSync(${JSON.stringify(join(dir, 'github.json'))}, 'utf8'));
if (args[0] !== 'api' || args.length !== 2 || !(args[1] in github)) { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1); }
process.stdout.write(JSON.stringify(github[args[1]]));
`);
  chmodSync(join(dir, 'gh'), 0o755);
  return { dir, calls: () => { try { return readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } } };
};
const run = (body, repository, github = {}) => {
  const { dir, calls } = standIn(github);
  const env = { PATH: `${dir}:${process.env.PATH}` };
  if (repository) env.GITHUB_REPOSITORY = repository;
  if (body !== undefined) env.PR_BODY = body;
  return { ...spawnSync(process.execPath, [script], { encoding: 'utf8', env }), calls: calls() };
};
const MARK = '<!-- findings-ticket: scripts/finding.mjs -->';
const ticket = (lines, { mark = MARK } = {}) => ({ number: 3012, state: 'open', body: `${mark}\nThe findings.\n\n## Acceptance\n\n${lines.map(line => `- [ ] ${line} — from PR #3001 <!-- finding: ${encodeURIComponent(line.toLowerCase())} -->`).join('\n')}\n\n## Hermes charter\n\n- [ ] **Home.** Each line names its own Home.\n` });
const comment = (issue = 3012) => ({ id: 345, issue_url: `https://api.github.com/repos/o/r/issues/${issue}`, body: 'Judged wrong: …' });
/** GitHub as it is when the line was answered: a findings ticket #3012 that lists it, and the answer on it. */
const answered = (more = {}) => ({ 'repos/o/r/issues/3012': ticket(['The key field blurs']), 'repos/o/r/issues/comments/345': comment(), ...more });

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
  assert.equal(run(ok, 'o/r', answered()).status, 0);
  assert.equal(run(ok, undefined, answered()).status, 0, 'outside a workflow, the repository is the link\'s');
  for (const closing of ['Fixes #3012', 'resolves: #3012', 'Closes o/r#3012', 'Closes https://github.com/o/r/issues/3012']) {
    assert.equal(run(ok.replace('Closes #3012', closing), 'o/r', answered()).status, 0, closing);
  }
  const refused = [
    ['no link', 'Closes #3012\n- [ ] A line judged wrong, with no link\n'],
    ['the issue, not a comment on it', 'Closes #3012\n- [ ] A — from B, judged wrong: https://github.com/o/r/issues/3012\n'],
    // The closing rule's own cases name the line the ticket lists, so only that rule can refuse them (#3179).
    ['a comment on an issue the body does not close', `Closes #3013\n- [ ] The key field blurs — from PR #3001, judged wrong: ${answer}\n`],
    ['a body that only mentions the issue', `See #3012\n- [ ] The key field blurs — from PR #3001, judged wrong: ${answer}\n`],
    ['a charter line, which is no findings line', `Closes #3012\n- [ ] **Home.** Each line names its own Home: ${answer}\n`],
    ['an ordinary acceptance line', `Closes #3012\n- [ ] A unit test of each case: ${answer}\n`],
    ['a comment in another repository', 'Closes #3012\n- [ ] A — from B, judged wrong: https://github.com/x/y/issues/3012#issuecomment-1\n'],
    ['the issue of another repository closed', `Closes x/y#3012\n- [ ] The key field blurs — from PR #3001, judged wrong: ${answer}\n`],
  ];
  for (const [why, body] of refused) {
    const result = run(body, 'o/r', answered());
    assert.equal(result.status, 1, why);
    assert.match(result.stderr, /- \[ \] /, why);
  }
});

// #3136: the step reads the ticket and the answer, so a made-up link, or a line the ticket never wrote, still fails.
test('an unticked line passes only when its answer is a real comment on a findings ticket that lists the line', () => {
  const ok = 'Closes #3012\n\n- [ ] The key field blurs — from PR #3001: judged wrong, answered at https://github.com/o/r/issues/3012#issuecomment-345\n';
  const passed = run(ok, 'o/r', answered());
  assert.equal(passed.status, 0, passed.stderr);
  assert.deepEqual(passed.calls, ['api repos/o/r/issues/3012', 'api repos/o/r/issues/comments/345'], 'the ticket and the comment, over REST');
  const refused = [
    ['a missing comment', answered({ 'repos/o/r/issues/comments/345': undefined }), /comment 345 .*Not Found/],
    ['a comment on another issue', answered({ 'repos/o/r/issues/comments/345': comment(3099) }), /comment 345 is on #3099, not #3012/],
    ['a closed issue without the findings-ticket mark', answered({ 'repos/o/r/issues/3012': ticket(['The key field blurs'], { mark: '' }) }), /#3012 is no findings ticket/],
    ['a line not on the ticket', answered({ 'repos/o/r/issues/3012': ticket(['Another line']) }), /#3012 does not list "The key field blurs"/],
    ['an issue that cannot be read', answered({ 'repos/o/r/issues/3012': undefined }), /could not read #3012.*Not Found/],
  ];
  for (const [why, github, reason] of refused) {
    for (const [path, value] of Object.entries(github)) if (value === undefined) delete github[path];
    const result = run(ok, 'o/r', github);
    assert.equal(result.status, 1, why);
    assert.match(result.stderr, /- \[ \] The key field blurs/, why);
    assert.match(result.stderr, reason, why);
  }
  const ticked = run('Closes #3012\n\n- [x] Done: tests/a.test.mjs:3\n', 'o/r');
  assert.deepEqual([ticked.status, ticked.calls], [0, []], 'a body with every box ticked reads nothing');
});

// #3179 (CodeRabbit's review of #3170): scripts/finding.mjs accepts a title that holds ` — from ` itself, so the line is
// read as the ticket wrote it, its identity left out, not cut at its first ` — from `.
test('an answered line whose title holds the source separator passes as the ticket wrote it, and fails with its source changed', () => {
  const answer = 'https://github.com/o/r/issues/3012#issuecomment-345';
  const github = answered({ 'repos/o/r/issues/3012': ticket(['A — from B']) });
  const ok = run(`Closes #3012\n\n- [ ] A — from B — from PR #3001: judged wrong, answered at ${answer}\n`, 'o/r', github);
  assert.equal(ok.status, 0, ok.stderr);
  const changed = run(`Closes #3012\n\n- [ ] A — from B — from PR #3999: judged wrong, answered at ${answer}\n`, 'o/r', github);
  assert.equal(changed.status, 1);
  assert.match(changed.stderr, /#3012 does not list/);
  const longer = run(`Closes #3012\n\n- [ ] A — from B — from PR #30011: judged wrong, answered at ${answer}\n`, 'o/r', github);
  assert.equal(longer.status, 1, 'a source the ticket\'s only begins is another source');
  const url = answered({ 'repos/o/r/issues/3012': { ...ticket([]), body: `${MARK}\n\n## Acceptance\n\n- [ ] A — from B — from https://github.com/o/r/pull/3001 <!-- finding: a%20%E2%80%94%20from%20b -->\n` } });
  assert.equal(run(`Closes #3012\n\n- [ ] A — from B — from https://github.com/o/r/pull/3001: judged wrong, answered at ${answer}\n`, 'o/r', url).status, 0);
  assert.equal(run(`Closes #3012\n\n- [ ] A — from B — from https://github.com/o/r/pull/3001/files: judged wrong, answered at ${answer}\n`, 'o/r', url).status, 1, 'a source the line extends is another source');
  // A finding whose own source cites the comment, copied with nothing after it, carries no answer (CodeRabbit's review of #3188).
  const cited = answered({ 'repos/o/r/issues/3012': { ...ticket([]), body: `${MARK}\n\n## Acceptance\n\n- [ ] A — from B — from ${answer} <!-- finding: a%20%E2%80%94%20from%20b -->\n` } });
  const quoted = run(`Closes #3012\n\n- [ ] A — from B — from ${answer}\n`, 'o/r', cited);
  assert.equal(quoted.status, 1);
  assert.match(quoted.stderr, /is in the finding as #3012 wrote it, not in its answer/);
  assert.equal(run(`Closes #3012\n\n- [ ] A — from B — from ${answer}: judged wrong, answered at ${answer}\n`, 'o/r', cited).status, 0);
  // A line a person shortened to its title still passes by its title.
  assert.equal(run(`Closes #3012\n\n- [ ] The key field blurs — from the review: judged wrong, answered at ${answer}\n`, 'o/r', answered()).status, 0);
});

test('an empty or missing body passes: a push or a merge-queue group has no body to read', () => {
  assert.equal(run('').status, 0);
  assert.equal(run(undefined).status, 0);
});

test('check runs it on a pull request only, before the verdict, from the event body, reading issues with its own token', () => {
  const { check } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = check.steps.find(s => s.run === 'node scripts/pr-body-ticked.mjs');
  assert.ok(step, 'check has the unticked-box step');
  assert.equal(step.if, "${{ github.event_name == 'pull_request' && steps.superseded.outputs.by == '' }}", 'skipped on a run a newer one superseded (#2867)');
  assert.equal(step.env.PR_BODY, '${{ github.event.pull_request.body }}');
  assert.equal(step.env.GH_TOKEN, '${{ github.token }}', 'the ticket and its answer are read with the job\'s token (#3136)');
  assert.equal(check.permissions.issues, 'read');
  assert.ok(check.steps.indexOf(step) < check.steps.length - 1, 'the verdict stays the last step');
  assert.equal(check.permissions['pull-requests'], undefined);
});
