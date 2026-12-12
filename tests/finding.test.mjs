import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { areaKey, fileFinding, openAreas } from '../scripts/finding.mjs';
import { fakeGithub } from './fake-github-issues.mjs';

// #2903: a finding a session or a workflow files lands in its area's one open `needs-triage` issue, proved over a stand-in
// `gh` that answers only REST calls (tests/fake-github-issues.mjs).
const finding = (more = {}) => ({ area: 'Settings › Apps', title: 'The key field loses its focus on save', body: 'Seen on the Apps page: the field blurs.', source: 'review thread https://example.test/pr/5#r1', ...more });
const lines = body => body.split('\n').filter(line => /^- \[[ x]\] /.test(line) && !line.includes('**Home.**') && !/^- \[ \] (Nothing|Hermes's|Anything)/.test(line));

test('an area with no triage issue gets one, titled for its area, labelled needs-triage, the finding its one line and its body a comment', () => {
  const { gh, issues } = fakeGithub();
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.equal(filed.action, 'opened');
  const issue = issues[filed.number];
  assert.equal(issue.title, 'Settings › Apps: findings to triage');
  assert.deepEqual(issue.labels, ['needs-triage']);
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
  assert.match(issues[first.number].body, /## Hermes charter/, 'the line goes in the list, the charter stays after it');
  assert.ok(issues[first.number].body.indexOf('The list jumps') < issues[first.number].body.indexOf('## Hermes charter'));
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

test('area names that differ only in case or spacing find the same issue', () => {
  assert.equal(areaKey('Settings › Apps'), areaKey(' settings›apps '));
  assert.equal(areaKey('Plan board'), areaKey('plan  Board'));
  assert.notEqual(areaKey('Plan board'), areaKey('Team chat'));
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding({ area: 'Plan board' }), gh });
  const second = fileFinding({ repository: 'o/r', finding: finding({ area: 'plan  BOARD', title: 'Another' }), gh });
  assert.equal(second.number, first.number);
  assert.equal(Object.keys(issues).length, 1);
  assert.equal(issues[first.number].title, 'Plan board: findings to triage', 'the issue keeps the name it was opened with');
});

test('the issue is found by its marker, not by its title', () => {
  const { gh, issues } = fakeGithub({
    40: { title: 'Settings › Apps: findings to triage', body: 'written by a person, no marker', labels: ['needs-triage'], state: 'open', comments: [] },
  });
  const filed = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.equal(filed.action, 'opened');
  assert.notEqual(filed.number, 40);
  const renamed = fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh });
  issues[filed.number].title = 'Renamed by triage';
  const afterRename = fileFinding({ repository: 'o/r', finding: finding({ title: 'Third' }), gh });
  assert.equal(renamed.number, filed.number);
  assert.equal(afterRename.number, filed.number);
});

for (const [moved, change] of [
  ['ready-for-agent', issue => { issue.labels = ['ready-for-agent', 'enhancement']; }],
  ['needs-info', issue => { issue.labels = ['needs-info']; }],
  ['wontfix', issue => { issue.labels = ['wontfix']; }],
  ['ready-for-agent beside a needs-triage left on it', issue => { issue.labels = ['needs-triage', 'ready-for-agent']; }],
  ['closed', issue => { issue.state = 'closed'; }],
]) {
  test(`an area whose issue was moved on (${moved}) gets a new triage issue, and the one moved on is not changed`, () => {
    const { gh, issues, calls } = fakeGithub();
    const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
    change(issues[first.number]);
    const before = JSON.stringify(issues[first.number]);
    const writesBefore = calls.length;
    const next = fileFinding({ repository: 'o/r', finding: finding(), gh });
    assert.equal(next.action, 'opened', 'the same title in an issue moved on is a new finding of the new issue');
    assert.notEqual(next.number, first.number);
    assert.equal(JSON.stringify(issues[first.number]), before);
    assert.ok(calls.slice(writesBefore).every(({ args }) => !args.some(arg => arg.includes(`/issues/${first.number}`))), 'no call names the issue being built');
  });
}

test('an issue on a later page of the open list is still found', () => {
  const crowd = Object.fromEntries(Array.from({ length: 150 }, (_, n) => [n + 1, { title: `old ${n}`, body: '', labels: ['needs-triage'], state: 'open', comments: [] }]));
  const { gh, issues } = fakeGithub(crowd);
  const first = fileFinding({ repository: 'o/r', finding: finding(), gh });
  assert.ok(first.number > 150);
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'Other' }), gh });
  assert.equal(second.number, first.number);
  assert.equal(lines(issues[first.number].body).length, 2);
});

test('the open areas are listed, each once, so a session reuses a name instead of spelling a new one', () => {
  const { gh, issues } = fakeGithub();
  fileFinding({ repository: 'o/r', finding: finding({ area: 'Team chat' }), gh });
  const plan = fileFinding({ repository: 'o/r', finding: finding({ area: 'Plan board' }), gh });
  fileFinding({ repository: 'o/r', finding: finding({ area: 'plan board', title: 'b' }), gh });
  const moved = fileFinding({ repository: 'o/r', finding: finding({ area: 'ci' }), gh });
  issues[moved.number].labels = ['ready-for-agent'];
  assert.deepEqual(openAreas({ repository: 'o/r', gh }), [
    { area: 'Plan board', number: plan.number, url: `https://example.test/${plan.number}` },
    { area: 'Team chat', number: plan.number - 1, url: `https://example.test/${plan.number - 1}` },
  ]);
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
  assert.deepEqual(issues[filed.number].labels, ['needs-triage', 'bug']);
  assert.throws(() => fileFinding({ repository: 'o/r', finding: finding({ category: 'flaky' }), gh }), /category/);
});

test('a source that holds " — from " does not hide a title already listed', () => {
  const { gh, issues } = fakeGithub();
  const first = fileFinding({ repository: 'o/r', finding: finding({ source: 'PR #4 — from its second round' }), gh });
  const again = fileFinding({ repository: 'o/r', finding: finding({ source: 'PR #5' }), gh });
  assert.equal(again.action, 'commented');
  assert.equal(lines(issues[first.number].body).length, 1);
});

test('a body longer than GitHub keeps is cut in its comment, with a line that says so', () => {
  const { gh, issues } = fakeGithub();
  const filed = fileFinding({ repository: 'o/r', finding: finding({ body: 'x'.repeat(70000) }), gh });
  const [comment] = issues[filed.number].comments;
  assert.ok(comment.length <= 65536, `${comment.length}`);
  assert.match(comment, /cut here/);
});

// The command line, with a `gh` on PATH that records its arguments and what it was given on stdin.
test('the command files a finding with the body read from a file, and lists the areas, through gh api alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finding-'));
  try {
    const log = join(dir, 'calls.jsonl');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const input = process.argv.includes('--input') ? fs.readFileSync(0, 'utf8') : undefined;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
const line = process.argv.slice(2).join(' ');
if (line.includes('labels=needs-triage')) process.stdout.write('[]');
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/77#c"}');
else process.stdout.write('{"number":77,"html_url":"https://example.test/77"}');
`);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'body.md'), 'The body, from a file.\n`with` a backtick.');
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'Team chat', '--title', 'A title', '--source', 'PR #3', '--body-file', join(dir, 'body.md')], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr);
    assert.match(filed.stdout, /opened #77/);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.ok(calls.every(call => call.args[0] === 'api'));
    const created = JSON.parse(calls.find(call => call.args.join(' ') === 'api --method POST repos/o/r/issues --input -').input);
    assert.equal(created.title, 'Team chat: findings to triage');
    const comment = JSON.parse(calls.find(call => call.args.join(' ').endsWith('/comments --input -')).input);
    assert.match(comment.body, /`with` a backtick\./);
    const listed = spawnSync('node', ['scripts/finding.mjs', 'areas'], { encoding: 'utf8', env });
    assert.equal(listed.status, 0, listed.stderr);
    assert.match(listed.stdout, /no area has an open triage issue/i);
    const wrong = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'x'], { encoding: 'utf8', env });
    assert.notEqual(wrong.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
