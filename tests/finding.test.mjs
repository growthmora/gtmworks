import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INTAKE, areas, fileFinding } from '../scripts/finding.mjs';
import { AREA_LABELS, fakeGithub } from './fake-github-issues.mjs';

// #2903: a finding a session or a workflow files lands in its area's one open `needs-triage` issue. An area is one of the
// repository's `area:` labels (decision 0178), and the issue is found by its labels, never its title. Proved over a
// stand-in `gh` that answers only REST calls (tests/fake-github-issues.mjs).

const finding = (more = {}) => ({ area: 'area:apps', title: 'The key field loses its focus on save', body: 'Seen on the Apps page: the field blurs.', source: 'review thread https://example.test/pr/5#r1', ...more });
// The findings' lines as a reader sees them: the hidden identity at each one's end left out.
const lines = body => body.split('\n').filter(line => /^- \[[ x]\] /.test(line) && !line.includes('**Home.**') && !/^- \[ \] (Nothing|Hermes's|Anything)/.test(line)).map(line => line.replace(/ <!-- finding: \S+ -->$/, ''));

test('an area with no triage issue gets one, titled for its area, labelled needs-triage and its area, the finding its one line and its body a comment', () => {
  const { gh, issues } = fakeGithub();
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.equal(filed.action, 'opened');
  const issue = issues[filed.number];
  assert.equal(issue.title, 'Findings to triage: area:apps');
  assert.deepEqual(issue.labels, ['needs-triage', 'area:apps']);
  assert.deepEqual(lines(issue.body), ['- [ ] The key field loses its focus on save — from review thread https://example.test/pr/5#r1']);
  assert.match(issue.body, /## Hermes charter/, 'it carries the charter every ticket carries');
  assert.equal(issue.comments.length, 1);
  assert.match(issue.comments[0], /The key field loses its focus on save/);
  assert.match(issue.comments[0], /review thread https:\/\/example\.test\/pr\/5#r1/);
  assert.match(issue.comments[0], /Seen on the Apps page: the field blurs\./);
});

test('a second finding of the area is one more line on the same issue and one more comment, not a second issue', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'The list jumps when a key is added', source: 'PR #7, round 2', body: 'It jumps.' }), gh });
  assert.equal(second.action, 'added');
  assert.equal(second.number, first.number);
  assert.equal(Object.keys(issues).length, 1);
  assert.deepEqual(lines(issues[first.number].body), [
    '- [ ] The key field loses its focus on save — from review thread https://example.test/pr/5#r1',
    '- [ ] The list jumps when a key is added — from PR #7, round 2',
  ]);
  assert.ok(issues[first.number].body.indexOf('The list jumps') < issues[first.number].body.indexOf('## Hermes charter'), 'the line goes in the list, the charter stays after it');
  assert.equal(issues[first.number].comments.length, 2);
  assert.match(issues[first.number].comments[1], /It jumps\./);
});

test('a finding already listed gets a comment on the issue, not a second line', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
  const again = fileFinding({ repository: 'o/r', finding: finding({ title: '  the key field  loses its focus on save ', source: 'run https://example.test/run/9', body: 'Again.' }), gh });
  assert.equal(again.action, 'commented');
  assert.equal(again.number, first.number);
  assert.equal(lines(issues[first.number].body).length, 1);
  assert.equal(issues[first.number].comments.length, 2);
  assert.match(issues[first.number].comments[1], /again/i);
  assert.match(issues[first.number].comments[1], /run https:\/\/example\.test\/run\/9/);
});

test('an area that is no area: label is refused before anything is written, with the list of labels', () => {
  const { gh, issues, calls } = fakeGithub();
  for (const wrong of ['Settings › Apps', 'area:apps-old', 'Disorderly Engine']) {
    assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ area: wrong }), gh }), error => {
      for (const { name } of AREA_LABELS) assert.ok(error.message.includes(name), name);
      assert.match(error.message, /Test helpers and specs/, 'what each covers');
      return true;
    });
  }
  assert.deepEqual(issues, {});
  assert.ok(calls.every(({ args }) => !args.includes('--method')), 'no write');
});

test('the labels are read from GitHub: a label made at triage is an area at once', () => {
  const { gh, issues } = fakeGithub({}, { labels: [{ name: 'area:billing', description: 'Billing' }, { name: 'needs-triage', description: '' }] });
  const filed = fileFinding({ repository: 'o/r', finding: finding({ area: 'area:billing' }), gh });
  assert.deepEqual(issues[filed.number].labels, ['needs-triage', 'area:billing']);
  assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ area: 'area:apps' }), gh }), /area:billing/);
});

test('an area may be named without its prefix or in capitals, and is filed under its label', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding({ area: 'area:plan-board' }), gh });
  const second = fileFinding({ repository: 'o/r', finding: finding({ area: ' Plan-Board ', title: 'Another' }), gh });
  assert.equal(second.number, first.number);
  assert.equal(Object.keys(issues).length, 1);
});

test('an area\'s triage issue is found by its labels, whatever its title, and an issue of another area or with no area is not it', () => {
  const { gh, issues } = fakeGithub({
    40: { title: 'Findings to triage: area:apps', body: 'labelled for another area', labels: ['needs-triage', 'area:settings'], state: 'open', comments: [] },
    41: { title: 'Findings to triage: area:apps', body: 'no area label', labels: ['needs-triage'], state: 'open', comments: [] },
    42: { title: 'Renamed by a person', body: `${INTAKE}\n## Acceptance\n\n- [ ] Old — from PR #1\n\n## Hermes charter\n`, labels: ['needs-triage', 'area:apps'], state: 'open', comments: [] },
  });
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.equal(filed.action, 'added');
  assert.equal(filed.number, 42);
  assert.deepEqual(lines(issues[42].body), ['- [ ] Old — from PR #1', '- [ ] The key field loses its focus on save — from review thread https://example.test/pr/5#r1']);
  assert.equal(issues[40].comments.length + issues[41].comments.length, 0);
});

// CodeRabbit's late review of #2915 (#2927): triage may give an ordinary report an `area:` label while it is still in
// `needs-triage`. The intake is the issue this script opened, known by the mark it writes, so such a report is never it.
test('an ordinary report labelled needs-triage and the area is not the area\'s triage issue: only an issue carrying the mark this script writes is', () => {
  const report = '## What happens\n\nThe key field blurs.\n\n## Acceptance\n\n- [ ] The field keeps its focus — from a report\n';
  const { gh, issues } = fakeGithub({ 30: { title: 'The key field blurs', body: report, labels: ['needs-triage', 'area:apps', 'bug'], state: 'open', comments: [] } });
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.equal(filed.action, 'opened', 'the finding opens the area\'s own triage issue');
  assert.notEqual(filed.number, 30);
  assert.equal(issues[30].body, report, 'the report\'s body is not changed');
  assert.equal(issues[30].comments.length, 0, 'and nothing is commented on it');
  assert.ok(issues[filed.number].body.includes(INTAKE), 'the issue it opens carries the mark');
  assert.equal(fileFinding({ repository: 'o/r', finding: finding({ title: 'Second' }), gh }).number, filed.number, 'and the next finding finds it by that mark');
  assert.equal(areas({ repository: 'o/r', gh }).find(({ name }) => name === 'area:apps').issue.number, filed.number, 'the areas list names it, not the report');
  // The title is still never read: a report titled as the finder titles its issues is no intake either.
  const { gh: other } = fakeGithub({ 31: { title: 'Findings to triage: area:apps', body: report, labels: ['needs-triage', 'area:apps'], state: 'open', comments: [] } });
  assert.notEqual(fileFinding({ repository: 'o/r', finding: finding(), gh: other }).number, 31);
});

// CodeRabbit's late review of #2915 (#2927): GitHub keeps 65,536 characters of an issue's body. A line that would pass it
// is not written: the finding is still filed, as its comment, and says the list is full.
test('a finding whose line would push the body past GitHub\'s 65,536 characters is still filed as its comment, which says the list is full, and the area keeps one triage issue', () => {
  const { gh: working, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh: working });
  const body = issues[first.number].body;
  const at = body.indexOf('## Hermes charter');
  issues[first.number].body = `${body.slice(0, at)}${'x'.repeat(65536 - body.length - 80)}\n\n${body.slice(at)}`;
  const full = issues[first.number].body;
  // GitHub refuses a longer body: the stand-in does as it does.
  const gh = Object.assign((args, input) => {
    if (args.includes('PATCH') && JSON.parse(input).body?.length > 65536) throw new Error('HTTP 422: body is too long (maximum is 65536 characters)');
    return working(args, input);
  }, { settle: working.settle });
  const filed = fileFinding({ repository: 'o/r', finding: finding({ title: 'A finding with a long enough title to pass the limit', body: 'Its details.' }), gh });
  assert.deepEqual([filed.action, filed.number, filed.full], ['commented', first.number, true]);
  assert.equal(issues[first.number].body, full, 'the body is not written');
  assert.match(issues[first.number].comments.at(-1), /Its details\./);
  assert.match(issues[first.number].comments.at(-1), /list .*is full/i, 'the comment says the list is full');
  const later = fileFinding({ repository: 'o/r', finding: finding({ title: 'Yet another finding of the area, filed later on' }), gh });
  assert.deepEqual([later.action, later.number, later.full], ['commented', first.number, true], 'a later finding is filed the same way, never refused');
  assert.equal(Object.keys(issues).length, 1, 'one triage issue for the area');
  assert.equal(issues[first.number].comments.length, 3);
});

for (const [moved, change] of [
  ['ready-for-agent', issue => { issue.labels = ['ready-for-agent', 'area:apps', 'enhancement']; }],
  ['needs-info', issue => { issue.labels = ['needs-info', 'area:apps']; }],
  ['wontfix', issue => { issue.labels = ['wontfix', 'area:apps']; }],
  ['ready-for-agent beside a needs-triage left on it', issue => { issue.labels = ['needs-triage', 'area:apps', 'ready-for-agent']; }],
  ['closed', issue => { issue.state = 'closed'; }],
]) {
  test(`an area whose issue was moved on (${moved}) gets a new triage issue, and the one moved on is not changed`, () => {
    const { gh, issues, calls } = fakeGithub();
    const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
    change(issues[first.number]);
    const before = JSON.stringify(issues[first.number]);
    const callsBefore = calls.length;
    const next = fileFinding({ repository: 'o/r', finding: finding(), gh });
    assert.equal(next.action, 'opened', 'the same title in an issue moved on is a new finding of the new issue');
    assert.notEqual(next.number, first.number);
    assert.equal(JSON.stringify(issues[first.number]), before);
    assert.ok(calls.slice(callsBefore).every(({ args }) => !args.some(arg => arg.includes(`/issues/${first.number}`))), 'no call names the issue being built');
  });
}

test('an issue triage moves on between the list and the write is not written: the finding opens a new issue', () => {
  const { gh: working, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh: working });
  // Triage moves it on and fills the charter right after the finder read the list.
  const gh = Object.assign((args, input) => {
    const out = working(args, input);
    if (args.join(' ').includes('issues?state=open')) { issues[first.number].labels = ['ready-for-agent', 'area:apps']; issues[first.number].body += '\nHome filled by triage'; }
    return out;
  }, { settle: working.settle });
  const next = fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh });
  assert.equal(next.action, 'opened');
  assert.notEqual(next.number, first.number);
  assert.deepEqual(issues[first.number].labels, ['ready-for-agent', 'area:apps']);
  assert.match(issues[first.number].body, /Home filled by triage$/, 'its body is as triage left it');
  assert.equal(lines(issues[first.number].body).length, 1, 'no line added');
  assert.equal(issues[first.number].comments.length, 1, 'no comment added');
});

test('a line goes on the body as it is just before the write, keeping an edit triage made since the list was read', () => {
  const { gh: working, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh: working });
  const gh = Object.assign((args, input) => {
    const out = working(args, input);
    if (args.join(' ').includes('issues?state=open')) issues[first.number].body = issues[first.number].body.replace('## Acceptance', 'A note from triage.\n\n## Acceptance');
    return out;
  }, { settle: working.settle });
  fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh });
  assert.match(issues[first.number].body, /A note from triage\./);
  assert.equal(lines(issues[first.number].body).length, 2);
});

test('the details comment is posted before the line, so a filing cut between them is completed by its retry', () => {
  const { gh: working, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh: working });
  const gh = Object.assign((args, input) => { if (args.includes('PATCH')) throw new Error('cut'); return working(args, input); }, { settle: working.settle });
  assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh }), /cut/);
  assert.equal(issues[first.number].comments.length, 2, 'the details arrived');
  assert.equal(fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh: working }).action, 'added', 'the retry adds the line');
  assert.equal(lines(issues[first.number].body).length, 2);
});

test('findings filed one after another while GitHub\'s list lags behind a new issue converge on one issue', () => {
  const { gh, issues, lagging } = fakeGithub();
  // Every issue the finder opens is missing from the list until the finder has waited for it to settle.
  const opening = (args, input) => {
    const out = gh(args, input);
    if (args.join(' ') === 'api --method POST repos/o/r/issues --input -') lagging.add(JSON.parse(out).number);
    return out;
  };
  const settle = () => lagging.clear();
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh: opening, settle: () => {} });
  // The second filing comes before the list shows the first issue: it opens its own, then, once settled, sees the first.
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'Second' }), gh: opening, settle });
  assert.equal(second.number, first.number, 'filed in the lower-numbered issue');
  assert.equal(second.action, 'added');
  const extra = Object.keys(issues).map(Number).find(number => number !== first.number);
  assert.equal(issues[extra].state, 'closed');
  assert.equal(issues[extra].state_reason, 'duplicate');
  assert.match(issues[extra].comments.at(-1), new RegExp(`Duplicate of #${first.number}`));
  assert.deepEqual(lines(issues[first.number].body).map(line => line.split(' — ')[0]), ['- [ ] The key field loses its focus on save', '- [ ] Second']);
  assert.match(issues[first.number].comments.at(-1), /Second/, 'the details are on the issue that stays');
  const open = Object.values(issues).filter(issue => issue.state === 'open' && issue.labels.includes('needs-triage') && issue.labels.includes('area:apps'));
  assert.equal(open.length, 1, 'one open triage issue for the area');
});

test('a filing that opens the lowest issue of its area keeps it, and waits once for the list to settle', () => {
  const { gh, issues } = fakeGithub();
  let settled = 0;
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh, settle: () => { settled++; } });
  assert.equal(filed.action, 'opened');
  assert.equal(issues[filed.number].state, 'open');
  assert.equal(settled, 1);
  fileFinding({ repository: 'o/r', finding: finding({ title: 'Second' }), gh, settle: () => { settled++; } });
  assert.equal(settled, 1, 'no wait when the issue was found');
});

test('an issue on a later page of the open list is still found', () => {
  const crowd = Object.fromEntries(Array.from({ length: 150 }, (_, n) => [n + 1, { title: `old ${n}`, body: INTAKE, labels: ['needs-triage', 'area:apps', 'needs-info'], state: 'open', comments: [] }]));
  const { gh, issues } = fakeGithub(crowd);
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.ok(first.number > 150);
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh });
  assert.equal(second.number, first.number);
  assert.equal(lines(issues[first.number].body).length, 2);
});

test('the areas are every area: label with what it covers and its open triage issue, if it has one', () => {
  const { gh, issues } = fakeGithub();
  const chat = fileFinding({ repository: 'o/r', finding: finding({ area: 'area:team-chat' }), gh });
  const moved = fileFinding({ repository: 'o/r', finding: finding({ area: 'area:ci' }), gh });
  issues[moved.number].labels = ['ready-for-agent', 'area:ci'];
  const listed = areas({ repository: 'o/r', gh });
  assert.deepEqual(listed.map(({ name }) => name), AREA_LABELS.map(({ name }) => name), 'the labels only, needs-triage and bug left out');
  assert.deepEqual(listed.find(({ name }) => name === 'area:team-chat'), { name: 'area:team-chat', description: 'The Team chat', issue: { number: chat.number, url: `https://example.test/${chat.number}` } });
  assert.equal(listed.find(({ name }) => name === 'area:ci').issue, undefined, 'an issue moved on is no triage issue');
});

test('a finding with no area, title or source is refused before any call, and a title is kept to one line', () => {
  const { gh, calls, issues } = fakeGithub();
  for (const missing of ['area', 'title', 'source']) assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ [missing]: '  ' }), gh }), new RegExp(missing));
  assert.equal(calls.length, 0);
  const filed = fileFinding({ repository: 'o/r', finding: finding({ title: 'two\nlines' }), gh });
  assert.deepEqual(lines(issues[filed.number].body), ['- [ ] two lines — from review thread https://example.test/pr/5#r1']);
});

test('a finding may name its category, which the issue it opens carries, and any other category is refused', () => {
  const { gh, issues } = fakeGithub();
  const filed = fileFinding({ repository: 'o/r', finding: finding({ category: 'bug' }), gh });
  assert.deepEqual(issues[filed.number].labels, ['needs-triage', 'area:apps', 'bug']);
  assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ category: 'flaky' }), gh }), /category/);
});

test('a source that holds " — from " does not hide a title already listed', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding({ source: 'PR #4 — from its second round' }), gh });
  const again = fileFinding({ repository: 'o/r', finding: finding({ source: 'PR #5' }), gh });
  assert.equal(again.action, 'commented');
  assert.equal(lines(issues[first.number].body).length, 1);
});

test('a title that is the start of a listed one, up to its " — from ", is a finding of its own', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding({ title: 'a — from b' }), gh });
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'a' }), gh });
  assert.equal(second.action, 'added');
  assert.equal(lines(issues[first.number].body).length, 2);
  assert.equal(fileFinding({ repository: 'o/r', finding: finding({ title: 'A — from  b' }), gh }).action, 'commented', 'the same title, in other case and spacing');
});

test('a line a person wrote without an identity still counts as listed by its title', () => {
  const { gh } = fakeGithub({ 42: { title: 'x', body: `${INTAKE}\n## Acceptance\n\n- [ ] The key field loses its focus on save — from a call\n\n## Hermes charter\n`, labels: ['needs-triage', 'area:apps'], state: 'open', comments: [] } });
  assert.equal(fileFinding({ repository: 'o/r', finding: finding(), gh }).action, 'commented');
});

test('a title with an emoji cut in half is still filed, and a label spelt with capitals is matched and kept as GitHub spells it', () => {
  const { gh, issues } = fakeGithub({}, { labels: [{ name: 'area:API', description: 'The API' }, { name: 'needs-triage', description: '' }] });
  const filed = fileFinding({ repository: 'o/r', finding: finding({ area: 'area:api', title: `a${'😀'.slice(0, 1)}b` }), gh });
  assert.deepEqual(issues[filed.number].labels, ['needs-triage', 'area:API']);
  assert.equal(fileFinding({ repository: 'o/r', finding: finding({ area: 'API', title: `a${'😀'.slice(0, 1)}b` }), gh }).action, 'commented');
});

test('a body longer than GitHub keeps is cut in its comment, with a line that says so', () => {
  const { gh, issues } = fakeGithub();
  const filed = fileFinding({ repository: 'o/r', finding: finding({ body: 'x'.repeat(70000) }), gh });
  const [comment] = issues[filed.number].comments;
  assert.ok(comment.length <= 65536, `${comment.length}`);
  assert.match(comment, /cut here/);
});

// The command line, with a `gh` on PATH that records its arguments and what it was given on stdin.
test('the command files a finding with the body read from a file, lists the areas and refuses an unknown one, through gh api alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finding-'));
  try {
    const log = join(dir, 'calls.jsonl');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const input = process.argv.includes('--input') ? fs.readFileSync(0, 'utf8') : undefined;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
const line = process.argv.slice(2).join(' ');
if (line.includes('/labels?')) process.stdout.write(JSON.stringify([{ name: 'area:team-chat', description: 'The Team chat' }, { name: 'bug', description: '' }]));
else if (line.includes('/issues?')) process.stdout.write('[]');
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/77#c"}');
else process.stdout.write('{"number":77,"html_url":"https://example.test/77"}');
`);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'body.md'), 'The body, from a file.\n`with` a backtick.');
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'area:team-chat', '--title', 'A title', '--source', 'PR #3', '--body-file', join(dir, 'body.md')], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr);
    assert.match(filed.stdout, /opened #77/);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(calls.every(call => call.args[0] === 'api'));
    const created = JSON.parse(calls.find(call => call.args.join(' ') === 'api --method POST repos/o/r/issues --input -').input);
    assert.equal(created.title, 'Findings to triage: area:team-chat');
    const comment = JSON.parse(calls.find(call => call.args.join(' ').endsWith('/comments --input -')).input);
    assert.match(comment.body, /`with` a backtick\./);
    const listed = spawnSync('node', ['scripts/finding.mjs', 'areas'], { encoding: 'utf8', env });
    assert.equal(listed.status, 0, listed.stderr);
    assert.equal(listed.stdout.trim(), 'area:team-chat\tThe Team chat\tno triage issue open');
    const unknown = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'Team chat ui', '--title', 'A', '--source', 'B'], { encoding: 'utf8', env });
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /area:team-chat\s+The Team chat/);
    const wrong = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'x'], { encoding: 'utf8', env });
    assert.notEqual(wrong.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the command files a finding into a full list with exit 0, and prints that the list is full', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finding-full-'));
  try {
    const log = join(dir, 'calls.jsonl');
    const issue = { number: 50, state: 'open', title: 'Findings to triage: area:ci', html_url: 'https://example.test/50', labels: [{ name: 'needs-triage' }, { name: 'area:ci' }], body: `${INTAKE}\n## Acceptance\n\n- [ ] Old — from PR #1\n${'x'.repeat(65500)}\n\n## Hermes charter\n` };
    writeFileSync(join(dir, 'issue.json'), JSON.stringify(issue));
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const input = process.argv.includes('--input') ? fs.readFileSync(0, 'utf8') : undefined;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
const line = process.argv.slice(2).join(' ');
const issue = fs.readFileSync(${JSON.stringify(join(dir, 'issue.json'))}, 'utf8');
if (line.includes('/labels?')) process.stdout.write(JSON.stringify([{ name: 'area:ci', description: 'CI' }]));
else if (line.includes('/issues?')) process.stdout.write('[' + issue + ']');
else if (line.includes('PATCH')) { process.stderr.write('HTTP 422: body is too long (maximum is 65536 characters)'); process.exit(1); }
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/50#c"}');
else process.stdout.write(issue);
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'A new finding', '--source', 'PR #3', '--body', 'Details.'], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr);
    assert.match(filed.stdout, /^commented #50 https:\/\/example\.test\/50\nthe list of #50 is full/);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(calls.filter(call => call.args.includes('PATCH')).length, 0, 'no write of the body is tried');
    assert.match(JSON.parse(calls.find(call => call.args.join(' ').endsWith('/comments --input -')).input).body, /Details\.[\s\S]*is full/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
