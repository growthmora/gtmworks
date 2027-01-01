import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FORM, INTAKE, TICKET, areas, briefParts, closedByOpenPulls, exportsName, fileFinding, namedIdentifiers, orderedAfter, untickedFindings } from '../scripts/finding.mjs';
import { AREA_LABELS, fakeGithub } from './fake-github-issues.mjs';

// #2903, #3130: a wish or a call for Omar a session or a workflow files lands in its area's one open `needs-triage` issue
// (the tests below that file `finding()`, which needs Omar); a fault lands on the area's findings ticket (the tests of #3130). An area is one of the
// repository's `area:` labels (decision 0178), and the issue is found by its labels, never its title. Proved over a
// stand-in `gh` that answers only REST calls (tests/fake-github-issues.mjs).

// The triage path's finding: one that needs Omar's call, so it holds only what is wrong (`wrong`) and why (#3130).
const brief = wrong => `**What is wrong**\n${wrong}\n\n**Why**\nA person loses what they typed; Omar decides whether the field keeps it.`;
const finding = ({ wrong = 'Seen on the Apps page: the field blurs.', ...more } = {}) => ({ area: 'area:apps', title: 'The key field loses its focus on save', body: brief(wrong), source: 'review thread https://example.test/pr/5#r1', needsOmar: true, ...more });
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
  const second = fileFinding({ repository: 'o/r', finding: finding({ title: 'The list jumps when a key is added', source: 'PR #7, round 2', wrong: 'It jumps.' }), gh });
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
  const again = fileFinding({ repository: 'o/r', finding: finding({ title: '  the key field  loses its focus on save ', source: 'run https://example.test/run/9', wrong: 'Again.' }), gh });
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
  const filed = fileFinding({ repository: 'o/r', finding: finding({ title: 'A finding with a long enough title to pass the limit', wrong: 'Its details.' }), gh });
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
  const filed = fileFinding({ repository: 'o/r', finding: finding({ wrong: 'x'.repeat(70000) }), gh });
  const [comment] = issues[filed.number].comments;
  assert.ok(comment.length <= 65536, `${comment.length}`);
  assert.match(comment, /cut here/);
});

// #3130 (Omar's decision 0194): a fault is filed as a complete brief and lands on its area's `ready-for-agent` findings
// ticket; only a wish or a call for Omar waits in the area's triage issue.
const faultBody = ({ wrong = 'The key field blurs on save in `app/settings/apps/key-field.tsx:40`.', fix = 'Keep the focus where the save started.', proof = 'tests/settings-apps.spec.ts: the field keeps its focus after a save.', home = 'About people: who typed the key.' } = {}) =>
  [['What is wrong', wrong], ['The fix', fix], ['Proved by', proof], ['Home', home]].filter(([, text]) => text !== null).map(([part, text]) => `## ${part}\n${text}`).join('\n\n');
const fault = (more = {}) => ({ area: 'area:apps', title: 'The key field loses its focus on save', source: 'review thread https://example.test/pr/5#r1', category: 'bug', body: faultBody(), ...more });
const TODAY = '2026-12-13';
const file = (gh, more, options = {}) => fileFinding({ repository: 'o/r', finding: fault(more), gh, today: TODAY, ...options });

test('a fault without its category, or without any of its four parts, is refused before any call, and the error prints the form', () => {
  const { gh, calls } = fakeGithub();
  const refusals = [
    [{ category: undefined }, /category/],
    [{ category: 'flaky' }, /category is one of/],
    [{ body: faultBody({ wrong: null }) }, /\*\*What is wrong\*\*/],
    [{ body: faultBody({ fix: null }) }, /\*\*The fix\*\*/],
    [{ body: faultBody({ proof: null }) }, /\*\*Proved by\*\*/],
    [{ body: faultBody({ home: null }) }, /\*\*Home\*\*/],
    [{ body: faultBody({ home: '' }) }, /\*\*Home\*\*/],
    [{ body: faultBody({ wrong: 'The field blurs.' }) }, /the file in its \*\*What is wrong\*\*/],
    [{ body: 'The field blurs in app/x.tsx.' }, /What is wrong.*The fix.*Proved by.*Home/s],
  ];
  for (const [more, reason] of refusals) {
    assert.throws(() => file(gh, more), error => {
      assert.match(error.message, reason, JSON.stringify(more));
      if (!/category is one of/.test(error.message)) assert.ok(error.message.includes(FORM), 'the form is printed');
      return true;
    });
  }
  assert.equal(calls.length, 0, 'nothing is read or written');
});

test('a part may be a Markdown heading or a bold line, its text below or on the same line; a heading quoted in a fence is no part', () => {
  assert.deepEqual(briefParts('**What is wrong:** it blurs in `a.tsx`.\n**The fix**\nkeep it\n### proved by\na test\n```\n## Home\n```\n'), { 'What is wrong': 'it blurs in `a.tsx`.', 'The fix': 'keep it', 'Proved by': 'a test\n```\n## Home\n```' });
  const { gh } = fakeGithub();
  assert.equal(file(gh, { body: '**What is wrong.** it blurs in `a.tsx`.\n**The fix.** keep it.\n**Proved by** a test.\n**Home** A removal.' }).action, 'opened');
});

test('a wish, or a finding for Omar, is accepted with what is wrong and why alone, and refused without either', () => {
  const { gh, issues } = fakeGithub();
  const why = '**What is wrong**\nThe board has no dark mode.\n\n**Why**\nOmar decides whether a person sees one.';
  const wish = file(gh, { category: 'wish', body: why, title: 'A dark board' });
  assert.equal(wish.kind, 'triage');
  assert.deepEqual(issues[wish.number].labels, ['needs-triage', 'area:apps', 'wish']);
  const call = file(gh, { category: undefined, needsOmar: true, body: why, title: 'A paid plan' });
  assert.deepEqual([call.kind, call.number, call.action], ['triage', wish.number, 'added'], 'the area\'s one triage issue');
  assert.match(issues[wish.number].comments.at(-1), /Needs Omar's call/);
  const forOmarFault = file(gh, { needsOmar: true, body: why, title: 'A bug only Omar can settle' });
  assert.equal(forOmarFault.number, wish.number, 'a bug marked --needs-omar waits for triage too');
  for (const body of ['**What is wrong**\nIt is missing.', '**Why**\nOmar decides.']) {
    assert.throws(() => file(gh, { category: 'wish', body }), error => /needs its part \*\*(What is wrong|Why)\*\*/.test(error.message) && error.message.includes(FORM));
    assert.throws(() => file(gh, { category: undefined, needsOmar: true, body }), /finding for Omar needs/);
  }
});

test('a fault opens its area\'s findings ticket when none is open: ready-for-agent, its category and its area, the line, the charter and the check-on-main rule', () => {
  const { gh, issues } = fakeGithub();
  const filed = file(gh);
  assert.deepEqual([filed.action, filed.kind], ['opened', 'fault']);
  const ticket = issues[filed.number];
  assert.equal(ticket.title, 'apps: findings of 2026-12-13');
  assert.deepEqual(ticket.labels, ['bug', 'area:apps', 'ready-for-agent'], 'ready-for-agent is added once its brief is posted');
  assert.ok(ticket.body.includes(TICKET), 'it carries the mark');
  assert.deepEqual(lines(ticket.body), ['- [ ] The key field loses its focus on save — from review thread https://example.test/pr/5#r1']);
  assert.match(ticket.body, /## Hermes charter[\s\S]*\*\*Home\.\*\* Each line names its own Home/);
  assert.match(ticket.body, /checks each line on `main` first/);
  assert.match(ticket.comments[0], /## The fix\nKeep the focus/);
  assert.match(ticket.comments[0], /Category: `bug`/);
  const second = file(gh, { title: 'The list jumps when a key is added' });
  assert.deepEqual([second.action, second.number], ['added', filed.number], 'the next fault of the area is one more line');
  assert.equal(lines(ticket.body).length, 2);
  const enhancement = file(gh, { title: 'The list could sort by name', category: 'enhancement' });
  assert.equal(enhancement.action, 'opened', 'a fault of the other category opens the area\'s ticket of its own category');
  assert.deepEqual(issues[enhancement.number].labels, ['enhancement', 'area:apps', 'ready-for-agent']);
  assert.equal(file(gh, { title: 'And by date', category: 'enhancement' }).number, enhancement.number);
  assert.equal(lines(ticket.body).length, 2, 'the bug ticket holds bugs alone');
  const other = file(gh, { area: 'area:ci', title: 'The check step is slow', body: faultBody({ wrong: 'scripts/ci-verdict.mjs reads every run.' }) });
  assert.notEqual(other.number, filed.number, 'another area has its own ticket');
  assert.equal(Object.values(issues).filter(issue => issue.labels.includes('needs-triage')).length, 0, 'no fault waits for triage');
});

// #4592: the full suite's ticketer reads a findings ticket back to see whether it names a failing test's file.
test('what the unticked lines of a findings ticket say is each line with the brief filed for it, met again included', () => {
  const { gh, issues } = fakeGithub();
  const { number } = file(gh);
  file(gh, { title: 'The list jumps', body: faultBody({ wrong: 'app/list.tsx jumps.' }) });
  file(gh, { body: faultBody({ wrong: 'app/again.tsx loses it too.' }) });
  const comments = [...issues[number].comments, 'Seen in app/elsewhere.tsx.'].map(body => ({ body, author_association: 'MEMBER', user: { login: 'someone' } }));
  const says = body => untickedFindings(body, comments).filter(text => !text.startsWith('**Home.**'));
  const [first, second] = says(issues[number].body).slice(0, 2);
  assert.match(first, /^The key field loses its focus on save[\s\S]*app\/again\.tsx/);
  assert.match(second, /^The list jumps[\s\S]*app\/list\.tsx/);
  assert.doesNotMatch(first, /app\/list\.tsx/);
  assert.doesNotMatch(says(issues[number].body).join(), /elsewhere/);
  assert.doesNotMatch(says(issues[number].body.replace('- [ ] The list', '- [x] The list')).join(), /app\/list\.tsx/);
  // The repository is public: the same words from an account with no place in it are no brief.
  const from = (author_association, login) => untickedFindings(issues[number].body, comments.map(comment => ({ ...comment, author_association, user: { login } }))).join();
  for (const place of ['OWNER', 'COLLABORATOR']) assert.match(from(place, 'someone'), /app\/list\.tsx/, place);
  assert.match(from('NONE', 'github-actions[bot]'), /app\/list\.tsx/);
  for (const place of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', undefined]) assert.doesNotMatch(from(place, 'github-actions'), /app\/list\.tsx/, String(place));
});

test('a fault is never written to the triage issue, nor to a ready-for-agent ticket this script did not open, and a wish never to the ticket', () => {
  const { gh, issues } = fakeGithub({ 40: { title: 'apps: a ticket by hand', body: '## Acceptance\n\n- [ ] x\n', labels: ['ready-for-agent', 'bug', 'area:apps'], state: 'open', comments: [] } });
  const intake = file(gh, { category: 'wish', body: '**What is wrong** x\n**Why** y', title: 'Wish' });
  const ticket = file(gh);
  assert.notEqual(ticket.number, intake.number);
  assert.notEqual(ticket.number, 40);
  assert.equal(issues[40].comments.length, 0);
  assert.equal(file(gh, { category: 'wish', body: '**What is wrong** x\n**Why** y', title: 'Wish 2' }).number, intake.number);
});

test('a ticket labelled building is never written: the fault opens the area\'s next ticket', () => {
  const { gh, issues, calls } = fakeGithub();
  const first = file(gh);
  issues[first.number].labels.push('building');
  const before = JSON.stringify(issues[first.number]);
  const callsBefore = calls.length;
  const next = file(gh, { title: 'Another fault' });
  assert.equal(next.action, 'opened');
  assert.notEqual(next.number, first.number);
  assert.equal(JSON.stringify(issues[first.number]), before, 'the ticket being built is not changed');
  assert.ok(calls.slice(callsBefore).every(({ args }) => !args.some(arg => arg.includes(`/issues/${first.number}`))), 'no call names it');
  assert.equal(file(gh, { title: 'A third' }).number, next.number, 'and the next fault joins the new ticket');
});

test('a ticket an open pull request closes is never written: the fault opens the area\'s next ticket', () => {
  const { gh, issues, pulls } = fakeGithub();
  const first = file(gh);
  pulls.push({ body: `Builds the findings.\n\nCloses #${first.number}\n` });
  const before = JSON.stringify(issues[first.number]);
  const next = file(gh, { title: 'Another fault' });
  assert.equal(next.action, 'opened');
  assert.notEqual(next.number, first.number);
  assert.equal(JSON.stringify(issues[first.number]), before);
  // The closing keywords GitHub reads; a mention alone, or another repository's issue, closes nothing here.
  const read = bodies => [...closedByOpenPulls({ repository: 'o/r', gh: fakeGithub({}, { pulls: bodies.map(body => ({ body })) }).gh })];
  assert.deepEqual(read(['fixes #3003', 'Resolved: #3004', 'closes o/r#3005', 'Closes https://github.com/o/r/issues/3006', 'See #3007', 'Closes x/y#3008', 'Closes https://github.com/x/y/issues/3009']), [3003, 3004, 3005, 3006]);
});

test('a ticket taken between the list and the write is not written: the fault opens the next ticket', () => {
  const { gh: working, issues } = fakeGithub();
  const first = file(working);
  const gh = Object.assign((args, input) => {
    const out = working(args, input);
    if (args.join(' ').includes('issues?state=open') && !issues[first.number].labels.includes('building')) issues[first.number].labels.push('building');
    return out;
  }, { settle: working.settle });
  const next = file(gh, { title: 'Other' });
  assert.equal(next.action, 'opened');
  assert.equal(lines(issues[first.number].body).length, 1);
  assert.equal(issues[first.number].comments.length, 1);
});

test('--effort high labels the ticket effort:high, opened or found; a medium finding leaves it as it is', () => {
  const { gh, issues } = fakeGithub();
  const first = file(gh);
  assert.ok(!issues[first.number].labels.includes('effort:high'));
  file(gh, { title: 'A large one', effort: 'high' });
  assert.ok(issues[first.number].labels.includes('effort:high'), 'added to the open ticket');
  issues[first.number].labels.push('building');
  const next = file(gh, { title: 'Large too', effort: 'high' });
  assert.deepEqual(issues[next.number].labels, ['bug', 'area:apps', 'effort:high', 'ready-for-agent'], 'opened with it');
  assert.throws(() => file(gh, { effort: 'low' }), /effort is high/);
});

test('a fault filed again under the same title is a comment on its ticket, not a second line', () => {
  const { gh, issues } = fakeGithub();
  const first = file(gh);
  const again = file(gh, { title: ' the key field loses its FOCUS on save', source: 'run https://example.test/run/9' });
  assert.deepEqual([again.action, again.number], ['commented', first.number]);
  assert.equal(lines(issues[first.number].body).length, 1);
  assert.match(issues[first.number].comments.at(-1), /met again[\s\S]*run https:\/\/example\.test\/run\/9/);
});

test('faults filed while GitHub\'s list lags behind a new ticket converge on one ticket', () => {
  const { gh, issues, lagging } = fakeGithub();
  const opening = (args, input) => {
    const out = gh(args, input);
    if (args.join(' ') === 'api --method POST repos/o/r/issues --input -') lagging.add(JSON.parse(out).number);
    return out;
  };
  const first = file(opening, {}, { settle: () => {} });
  const second = file(opening, { title: 'Second' }, { settle: () => lagging.clear() });
  assert.deepEqual([second.action, second.number], ['added', first.number]);
  const extra = Object.keys(issues).map(Number).find(number => number !== first.number);
  assert.equal(issues[extra].state_reason, 'duplicate');
  assert.match(issues[extra].comments.at(-1), /the area's findings ticket/);
});

// #3136: the dispatcher launches a session on a `ready-for-agent` ticket, so a ticket carries the label only once the
// brief of its first line is posted.
test('a new findings ticket is ready-for-agent only once its first brief is posted: a comment write that fails leaves no ready ticket without its brief', () => {
  const { gh: working, issues, calls } = fakeGithub();
  let labelledBeforeBrief = false;
  const watching = Object.assign((args, input) => {
    const out = working(args, input);
    if (args.join(' ') === 'api --method POST repos/o/r/issues --input -') labelledBeforeBrief = JSON.parse(input).labels.includes('ready-for-agent');
    return out;
  }, { settle: working.settle });
  const filed = file(watching);
  assert.equal(labelledBeforeBrief, false, 'opened without ready-for-agent');
  const order = calls.map(({ args }) => args.join(' ')).filter(line => /--method POST repos\/o\/r\/issues\/\d+\/(comments|labels)/.test(line));
  assert.deepEqual(order, [`api --method POST repos/o/r/issues/${filed.number}/comments --input -`, `api --method POST repos/o/r/issues/${filed.number}/labels --input -`], 'the brief, then the label');

  const { gh: base, issues: broken } = fakeGithub();
  const failing = Object.assign((args, input) => {
    if (/\/comments --input -$/.test(args.join(' '))) throw new Error('HTTP 502: comment write failed');
    return base(args, input);
  }, { settle: base.settle });
  assert.throws(() => file(failing), /comment write failed/);
  const ready = Object.values(broken).filter(issue => issue.state === 'open' && issue.labels.includes('ready-for-agent'));
  assert.deepEqual(ready, [], 'no open issue is ready for a session with a line that has no brief');
  assert.ok(Object.values(broken).every(issue => issue.state === 'closed'), 'the ticket left without its brief is closed');
  assert.equal(Object.keys(issues).length, 1);

  const { gh: base2, issues: unlabelled } = fakeGithub();
  const noLabel = Object.assign((args, input) => {
    if (/\/labels --input -$/.test(args.join(' '))) throw new Error('HTTP 502: label write failed');
    return base2(args, input);
  }, { settle: base2.settle });
  assert.throws(() => file(noLabel), /label write failed/);
  assert.ok(Object.values(unlabelled).every(issue => issue.state === 'closed'), 'a ticket that could not be made ready is closed, never left for no list to find');

  // A label write that fails in answer but landed: the ticket is ready with its brief, so it is not closed (#3170).
  const { gh: base3, issues: landed } = fakeGithub();
  const lostAnswer = Object.assign((args, input) => {
    const out = base3(args, input);
    if (/\/labels --input -$/.test(args.join(' '))) throw new Error('HTTP 502: the answer was lost');
    return out;
  }, { settle: base3.settle });
  assert.throws(() => file(lostAnswer), /answer was lost/);
  const [kept] = Object.values(landed);
  assert.deepEqual([kept.state, kept.labels.includes('ready-for-agent'), kept.comments.length], ['open', true, 1], 'left open, ready, with its brief');

  // A brief that failed before any label write is closed without a read, so a read that fails too strands nothing (#3185).
  const { gh: base4, issues: unread } = fakeGithub();
  const noBriefNoRead = Object.assign((args, input) => {
    const line = args.join(' ');
    if (/\/comments --input -$/.test(line)) throw new Error('HTTP 502: comment write failed');
    if (/^api repos\/o\/r\/issues\/\d+$/.test(line)) throw new Error('HTTP 502: read failed');
    return base4(args, input);
  }, { settle: base4.settle });
  assert.throws(() => file(noBriefNoRead), /comment write failed/);
  assert.ok(Object.values(unread).every(issue => issue.state === 'closed'), 'closed though the read would fail');
});

// #3145: a fault's comment is its whole brief, so one too long for a comment is refused before any write, never cut.
test('a fault whose brief would pass a comment\'s 65,536 characters is refused before any call, naming the part to shorten; a triage finding of the same length is still filed, cut', () => {
  const { gh, calls, issues } = fakeGithub();
  assert.throws(() => file(gh, { body: faultBody({ wrong: `The log of \`scripts/a.mjs\`:\n${'x'.repeat(70000)}` }) }), error => {
    assert.match(error.message, /65,536/);
    assert.match(error.message, /shorten its \*\*What is wrong\*\*/);
    return true;
  });
  assert.throws(() => file(gh, { body: faultBody({ proof: 'y'.repeat(70000) }) }), /shorten its \*\*Proved by\*\*/);
  assert.equal(calls.length, 0, 'nothing is read or written');
  const triage = fileFinding({ repository: 'o/r', finding: finding({ wrong: 'x'.repeat(70000) }), gh });
  assert.match(issues[triage.number].comments[0], /cut here/);
  // A brief just under the limit is filed whole, even into a full list, whose note it must also hold.
  const near = file(gh, { title: 'Near the limit', body: faultBody({ wrong: `In \`a.mjs\`: ${'z'.repeat(64000)}` }) });
  assert.doesNotMatch(issues[near.number].comments.at(-1), /cut here/);
});

// #3145: a filing that opened a ticket the list did not show, and then finds a lower one, closes its own only when its own
// finding is all it holds and no session took it.
const lagged = () => {
  const github = fakeGithub();
  const opening = Object.assign((args, input) => {
    const out = github.gh(args, input);
    if (args.join(' ') === 'api --method POST repos/o/r/issues --input -') github.lagging.add(JSON.parse(out).number);
    return out;
  }, { settle: () => {} });
  return { ...github, opening };
};

test('duplicate cleanup keeps a new ticket open when another filing added a line to it before the settle', () => {
  const { issues, lagging, opening } = lagged();
  const first = file(opening);
  let own;
  const second = file(opening, { title: 'Second' }, { settle: () => {
    own = Math.max(...Object.keys(issues).map(Number));
    // A third filing, which saw the second's ticket, adds its line there before the second one settles.
    lagging.clear();
    lagging.add(first.number);
    file(opening, { title: 'Third' });
    lagging.clear();
  } });
  assert.deepEqual([second.action, second.number], ['opened', own], 'its finding stays on its own ticket');
  assert.equal(issues[own].state, 'open');
  assert.deepEqual(lines(issues[own].body).map(line => line.split(' — ')[0]), ['- [ ] Second', '- [ ] Third']);
  assert.equal(lines(issues[first.number].body).length, 1, 'nothing moved to the lower ticket');
});

test('duplicate cleanup keeps a new ticket open when a session took it before the settle', () => {
  const { issues, lagging, opening } = lagged();
  const first = file(opening);
  let own;
  const second = file(opening, { title: 'Second' }, { settle: () => {
    own = Math.max(...Object.keys(issues).map(Number));
    issues[own].labels.push('building');
    lagging.clear();
  } });
  assert.deepEqual([second.action, second.number], ['opened', own]);
  assert.equal(issues[own].state, 'open', 'the ticket under its session is not closed');
  assert.equal(lines(issues[first.number].body).length, 1);
});

test('duplicate cleanup still closes a new ticket that holds only its own finding', () => {
  const { issues, lagging, opening } = lagged();
  const first = file(opening);
  const second = file(opening, { title: 'Second' }, { settle: () => lagging.clear() });
  assert.deepEqual([second.action, second.number], ['added', first.number]);
  const extra = Object.keys(issues).map(Number).find(number => number !== first.number);
  assert.equal(issues[extra].state, 'closed');
});

test('the areas list names each area\'s open findings ticket beside its triage issue, and not a taken one', () => {
  const { gh, issues, pulls } = fakeGithub();
  const ticket = file(gh);
  assert.deepEqual(areas({ repository: 'o/r', gh }).find(({ name }) => name === 'area:apps').ticket, { number: ticket.number, url: `https://example.test/${ticket.number}` });
  pulls.push({ body: `Closes #${ticket.number}` });
  assert.equal(areas({ repository: 'o/r', gh }).find(({ name }) => name === 'area:apps').ticket, undefined);
  pulls.pop();
  issues[ticket.number].labels.push('building');
  assert.equal(areas({ repository: 'o/r', gh }).find(({ name }) => name === 'area:apps').ticket, undefined);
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
else if (line.includes('/issues?') || line.includes('/pulls?')) process.stdout.write('[]');
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/77#c"}');
else process.stdout.write('{"number":77,"html_url":"https://example.test/77"}');
`);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'body.md'), '## What is wrong\nThe body, from a file.\n`with` a backtick.\n\n## Why\nOmar decides.');
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'area:team-chat', '--title', 'A title', '--source', 'PR #3', '--body-file', join(dir, 'body.md'), '--needs-omar'], { encoding: 'utf8', env });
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
    assert.equal(listed.stdout.trim(), 'area:team-chat\tThe Team chat\tno triage issue open\tno findings ticket open');
    const unknown = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'Team chat ui', '--title', 'A', '--source', 'B', '--category', 'wish', '--body', '**What is wrong** a.\n**Why** b.'], { encoding: 'utf8', env });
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
else if (line.includes('/pulls?')) process.stdout.write('[]');
else if (line.includes('PATCH')) { process.stderr.write('HTTP 422: body is too long (maximum is 65536 characters)'); process.exit(1); }
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/50#c"}');
else process.stdout.write(issue);
`);
    chmodSync(join(dir, 'gh'), 0o755);
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'A new finding', '--source', 'PR #3', '--body', '**What is wrong** Details.\n**Why** Omar decides.', '--needs-omar'], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr);
    assert.match(filed.stdout, /^commented #50 https:\/\/example\.test\/50\nthe list of #50 is full/);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.equal(calls.filter(call => call.args.includes('PATCH')).length, 0, 'no write of the body is tried');
    assert.match(JSON.parse(calls.find(call => call.args.join(' ').endsWith('/comments --input -')).input).body, /Details\.[\s\S]*is full/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the command files a fault with --category and --effort high on a findings ticket, prints the form, and refuses an incomplete fault with it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finding-fault-'));
  try {
    const log = join(dir, 'calls.jsonl');
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const input = process.argv.includes('--input') ? fs.readFileSync(0, 'utf8') : undefined;
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2), input }) + '\\n');
const line = process.argv.slice(2).join(' ');
if (line.includes('/labels?')) process.stdout.write(JSON.stringify([{ name: 'area:ci', description: 'CI' }]));
else if (line.includes('/issues?') || line.includes('/pulls?')) process.stdout.write('[]');
else if (line.endsWith('/comments --input -')) process.stdout.write('{"html_url":"https://example.test/78#c"}');
else process.stdout.write('{"number":78,"html_url":"https://example.test/78"}');
`);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'brief.md'), faultBody({ wrong: '`scripts/ci-verdict.mjs` reads every run.' }));
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const filed = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'Slow verdict', '--source', 'PR #3', '--body-file', join(dir, 'brief.md'), '--category', 'bug', '--effort', 'high'], { encoding: 'utf8', env });
    assert.equal(filed.status, 0, filed.stderr);
    assert.match(filed.stdout, /opened #78/);
    const calls = readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const created = JSON.parse(calls.find(call => call.args.join(' ') === 'api --method POST repos/o/r/issues --input -').input);
    assert.match(created.title, /^ci: findings of \d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(created.labels, ['bug', 'area:ci', 'effort:high']);
    const labelled = calls.find(call => call.args.join(' ') === 'api --method POST repos/o/r/issues/78/labels --input -');
    assert.deepEqual(JSON.parse(labelled.input).labels, ['ready-for-agent'], 'ready once its brief is posted (#3136)');
    const form = spawnSync('node', ['scripts/finding.mjs', 'form'], { encoding: 'utf8', env });
    assert.equal(form.stdout.trim(), FORM);
    const incomplete = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'A', '--source', 'B', '--body', 'It is slow.', '--category', 'bug'], { encoding: 'utf8', env });
    assert.equal(incomplete.status, 1);
    assert.ok(incomplete.stderr.includes(FORM), 'the form is printed');
    const flagLast = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'A', '--source', 'B', '--body', '**What is wrong** a\n**Why** b', '--needs-omar'], { encoding: 'utf8', env });
    assert.equal(flagLast.status, 0, flagLast.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #3775: a fault about code only an open pull request has is held on that pull request, not filed: a building session
// launched on it would start from a base `main` does not have (#3736 waited about an hour on #3738). The file each fault
// names under **What is wrong**, and the export it names after it (`path:name` or `path#name`), are read on `main`.
const onMain = { 'app/settings/apps/key-field.tsx': 'export function KeyField() {}\nexport const saved = 1;\n', 'scripts/ci-verdict.mjs': 'export { verdict };\n' };
const twin = { pulls: [
  { body: 'Closes #3736', files: ['lib/learning-tab.tsx', { filename: 'app/settings/apps/key-field.tsx', status: 'modified' }], head: { 'app/settings/apps/key-field.tsx': 'export function LearningTab() {}\n' } },
  { body: 'Another', files: ['README.md'] },
] };

test('a fault naming a file only an open pull request adds is refused with exit code 2, naming that pull request; the same fault naming a file on main is filed', () => {
  const { gh, issues, calls } = fakeGithub({}, { main: onMain, ...twin });
  assert.throws(() => file(gh, { body: faultBody({ wrong: 'The Learning tab keeps its old permission in `lib/learning-tab.tsx:12`.' }) }), error => {
    assert.equal(error.exitCode, 2);
    assert.match(error.message, /`lib\/learning-tab\.tsx` is not on `main`: an open pull request holds it/);
    assert.match(error.message, /#900 https:\/\/example\.test\/pull\/900/, 'the open pull request that adds it');
    assert.doesNotMatch(error.message, /#901/, 'not one that does not touch it');
    assert.match(error.message, /comment on that pull request/);
    return true;
  });
  assert.deepEqual(issues, {}, 'nothing is filed');
  assert.ok(calls.every(({ args }) => !args.includes('--method')), 'no write');
  const filed = file(gh, { body: faultBody({ wrong: 'The key field blurs in `app/settings/apps/key-field.tsx:40`.' }) });
  assert.equal(filed.action, 'opened', 'the broken twin: a file on main is filed');
});

test('a fault naming an export main lacks is refused, naming the open pull request that changes its file; one main has is filed', () => {
  const { gh, issues } = fakeGithub({}, { main: onMain, ...twin });
  for (const named of ['`app/settings/apps/key-field.tsx:LearningTab`', '`app/settings/apps/key-field.tsx#LearningTab`']) {
    assert.throws(() => file(gh, { body: faultBody({ wrong: `The tab's guard in ${named} lets a Member in.` }) }), error => {
      assert.equal(error.exitCode, 2);
      assert.match(error.message, /has no export `LearningTab` on `main`/);
      assert.match(error.message, /#900/);
      return true;
    });
  }
  assert.deepEqual(issues, {});
  assert.equal(file(gh, { body: faultBody({ wrong: 'The field in `app/settings/apps/key-field.tsx:KeyField` blurs; `scripts/ci-verdict.mjs#verdict` too, at `scripts/ci-verdict.mjs#L12`.' }) }).action, 'opened', 'a line anchor is no export');
});

test('a fault naming a file no open pull request adds is refused too, saying no pull request adds it; a URL or a bare name is not read', () => {
  const { gh } = fakeGithub({}, { main: onMain, ...twin });
  assert.throws(() => file(gh, { body: faultBody({ wrong: 'Seen in `lib/nowhere.mjs`.' }) }), error => {
    assert.equal(error.exitCode, 2);
    assert.match(error.message, /no open pull request holds it/);
    return true;
  });
  const filed = file(gh, { body: faultBody({ wrong: 'Seen at https://example.test/blob/main/lib/nowhere.mjs in `key-field.tsx`, from `app/settings/apps/key-field.tsx`.' }) });
  assert.equal(filed.action, 'opened');
});

test('a wish and a call for Omar name no file to build on: they are filed without reading main', () => {
  const { gh, calls } = fakeGithub({}, { main: onMain, ...twin });
  const wish = fileFinding({ repository: 'o/r', finding: finding({ needsOmar: false, category: 'wish', wrong: 'The tab in `lib/learning-tab.tsx` could say more.' }), gh });
  const call = fileFinding({ repository: 'o/r', finding: finding({ title: 'Another', wrong: 'The tab in `lib/learning-tab.tsx` shows keys.' }), gh });
  assert.deepEqual([wish.kind, call.kind], ['triage', 'triage']);
  assert.ok(calls.every(({ args }) => !args.join(' ').includes('/contents/')), 'main is not read');
});

test('the command exits 2 on a fault about code only an open pull request has', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finding-held-'));
  try {
    writeFileSync(join(dir, 'gh'), `#!/usr/bin/env node
const line = process.argv.slice(2).join(' ');
if (line.includes('/contents/')) { process.stderr.write('gh: Not Found (HTTP 404)'); process.exit(1); }
else if (line.includes('/pulls/7/files?')) process.stdout.write(JSON.stringify([{ filename: 'lib/learning-tab.tsx' }]));
else if (line.includes('/pulls?')) process.stdout.write(JSON.stringify([{ number: 7, html_url: 'https://example.test/pull/7', body: '' }]));
else { process.stderr.write('unexpected ' + line); process.exit(1); }
`);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, 'brief.md'), faultBody({ wrong: '`lib/learning-tab.tsx` lets a Member in.' }));
    const env = { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', FINDING_SETTLE_MS: '0' };
    const held = spawnSync('node', ['scripts/finding.mjs', 'file', '--area', 'ci', '--title', 'A', '--source', 'B', '--body-file', join(dir, 'brief.md'), '--category', 'bug'], { encoding: 'utf8', env });
    assert.equal(held.status, 2, held.stderr);
    assert.match(held.stderr, /#7 https:\/\/example\.test\/pull\/7/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// CodeRabbit's late review of #3777: a pull request is named only when it holds the code, never one that merely touches the file.
test('a pull request that changes the file without exporting the name at its head, or that removes the file, is not named', () => {
  const { gh } = fakeGithub({}, { main: onMain, pulls: [
    { body: 'Touches it', files: [{ filename: 'app/settings/apps/key-field.tsx', status: 'modified' }], head: { 'app/settings/apps/key-field.tsx': 'export const other = 1;\n' } },
    { body: 'Adds it', files: [{ filename: 'app/settings/apps/key-field.tsx', status: 'modified' }], head: { 'app/settings/apps/key-field.tsx': 'export { tab as LearningTab };\n' } },
    { body: 'Removes it', files: [{ filename: 'lib/learning-tab.tsx', status: 'removed' }] },
  ] });
  assert.throws(() => file(gh, { body: faultBody({ wrong: 'The guard in `app/settings/apps/key-field.tsx:LearningTab` lets a Member in.' }) }), error => {
    assert.match(error.message, /holds it, #901 /);
    assert.doesNotMatch(error.message, /#900/);
    return true;
  });
  assert.throws(() => file(gh, { body: faultBody({ wrong: 'The tab in `lib/learning-tab.tsx` lets a Member in.' }) }), error => {
    assert.match(error.message, /no open pull request holds it/);
    assert.doesNotMatch(error.message, /#902/);
    return true;
  });
});

// CodeRabbit's review of #3780: every binding of a declaration is an export, and a comment is none.
test('an export is read from every binding of a declaration and never from a comment', () => {
  assert.ok(exportsName('export const other = 1, LearningTab = 2;\n', 'LearningTab'), 'a later binding');
  assert.ok(exportsName('export let LearningTab: Tab = make();\n', 'LearningTab'), 'a typed binding');
  assert.ok(!exportsName('export const other = LearningTab;\n', 'LearningTab'), 'a value is no binding');
  assert.ok(!exportsName('export const other = make(a, LearningTab);\n', 'LearningTab'), 'an argument is no binding');
  assert.ok(!exportsName('export const LearningTabs = 1;\n', 'LearningTab'), 'a longer name');
  assert.ok(!exportsName('export const other = { a: 1, LearningTab: 2 };\n', 'LearningTab'), 'an object key is no binding');
  assert.ok(!exportsName('export const other = [1, LearningTab, 2];\n', 'LearningTab'), 'an array item is no binding');
  assert.ok(!exportsName('export const other = make(a, LearningTab = 1);\n', 'LearningTab'), 'a call argument is no binding');
  assert.ok(!exportsName('export const other = "a, LearningTab = 1";\n', 'LearningTab'), 'a string is no binding');
  assert.ok(!exportsName('export const a = 1\nfoo(x, LearningTab = 2)\n', 'LearningTab'), 'a declaration without a semicolon ends at its line');
  assert.ok(exportsName('export const a = 1,\n  LearningTab = f(x, y);\n', 'LearningTab'), 'a binding on the next line');
  assert.ok(!exportsName('// export function LearningTab() {}\n', 'LearningTab'), 'a line comment');
  assert.ok(!exportsName('/* export const LearningTab = 1; */\n', 'LearningTab'), 'a block comment');
  assert.ok(!exportsName('/*\n * export { LearningTab };\n */\n', 'LearningTab'), 'a block comment over lines');
  assert.ok(exportsName('const url = "https://example.test";\nexport function LearningTab() {}\n', 'LearningTab'), 'after a string holding //');
  assert.ok(exportsName("const pattern = /^\\/\\//;\nexport function LearningTab() {}\n", 'LearningTab'), 'after a regex holding \\/\\/');
  assert.ok(exportsName('const tag = `/* ${x} */`;\nexport const LearningTab = 1;\n', 'LearningTab'), 'after a template holding /*');
  assert.ok(!exportsName("const Tab = () => <p>Don't go</p>;\n// export function LearningTab() {}\n", 'LearningTab'), 'an apostrophe in JSX text ends at its line');
});

test('a fault naming an export of a file main lacks names only the pull request whose head exports it, and lists one whose head cannot be read apart', () => {
  const { gh } = fakeGithub({}, { main: onMain, pulls: [
    { body: 'Adds the file without it', files: ['lib/learning-tab.tsx'], head: { 'lib/learning-tab.tsx': 'export const other = 1;\n// export function LearningTab() {}\n' } },
    { body: 'Adds it', files: ['lib/learning-tab.tsx'], head: { 'lib/learning-tab.tsx': 'export const other = 1, LearningTab = 2;\n' } },
    { body: 'Unreadable', files: ['lib/learning-tab.tsx'], head: { 'lib/learning-tab.tsx': Object.assign(new Error('gh: Bad Gateway (HTTP 502)'), { stderr: 'gh: Bad Gateway (HTTP 502)' }) } },
  ] });
  assert.throws(() => file(gh, { body: faultBody({ wrong: 'The guard in `lib/learning-tab.tsx:LearningTab` lets a Member in.' }) }), error => {
    assert.equal(error.exitCode, 2);
    assert.match(error.message, /`lib\/learning-tab\.tsx` is not on `main`: an open pull request holds it, #901 /);
    assert.doesNotMatch(error.message, /#900/, 'the head that adds the file without the export');
    assert.match(error.message, /the head of #902 .*could not be read: check it by hand/);
    return true;
  });
  const lone = fakeGithub({}, { main: onMain, pulls: [{ body: 'Adds the file without it', files: ['lib/learning-tab.tsx'], head: { 'lib/learning-tab.tsx': 'export const other = 1;\n' } }] });
  assert.throws(() => file(lone.gh, { body: faultBody({ wrong: 'The guard in `lib/learning-tab.tsx:LearningTab` lets a Member in.' }) }), error => {
    assert.match(error.message, /no open pull request holds it: name the file as `main` has it/, 'the file hint, as the file is not on main');
    return true;
  });
  const unread = fakeGithub({}, { main: onMain, pulls: [{ body: 'Unreadable', files: ['lib/learning-tab.tsx'], head: { 'lib/learning-tab.tsx': new Error('gh: Bad Gateway (HTTP 502)') } }] });
  assert.throws(() => file(unread.gh, { body: faultBody({ wrong: 'The guard in `lib/learning-tab.tsx:LearningTab` lets a Member in.' }) }), error => {
    assert.match(error.message, /the head of #900 .*could not be read: check it by hand/);
    assert.doesNotMatch(error.message, /no open pull request holds it/, 'an unread head may hold it');
    return true;
  });
});

// #5494: the code a fault builds on may be named in any part of its brief, and by its name alone. #5470's **The fix** built on
// `ChatCounts`, which only the open #5469 held, while the files it named were on `main`: its session waited about 40 minutes.
const chats = 'app/recent-chats.tsx';
const beside = { fix: `Do the reading beside both panels, where \`ChatCounts\` (\`${chats}\`) already stands.` };
const listAlone = 'export function RecentChats() {}\n';
const withCounts = `${listAlone}export function ChatCounts() {}\n`;
const chatsPull = head => ({ body: 'Closes #5463', files: ['README.md', { filename: chats, status: 'modified' }], head: { [chats]: head } });
const chatFault = (parts, onlyPull = withCounts, main = { [chats]: listAlone }) => {
  const github = fakeGithub({}, { main: { ...onMain, ...main }, pulls: [chatsPull(onlyPull), { body: 'Another', files: ['README.md'] }] });
  return { ...github, run: () => file(github.gh, { body: faultBody({ wrong: `The step stands in \`${chats}\`.`, ...parts }) }) };
};

test('a fault whose fix builds on a name only an open pull request holds is refused with exit code 2, naming it; the same brief with the name on main is filed', () => {
  const { run, issues, calls } = chatFault(beside);
  assert.throws(run, error => {
    assert.equal(error.exitCode, 2);
    assert.match(error.message, /`ChatCounts` is in no file the brief names on `main`: an open pull request holds it, #900 https:\/\/example\.test\/pull\/900\./);
    assert.doesNotMatch(error.message, /#901/);
    assert.match(error.message, /comment on that pull request/);
    return true;
  });
  assert.deepEqual(issues, {}, 'nothing is filed');
  assert.ok(calls.every(({ args }) => !args.includes('--method')), 'no write');
  assert.equal(chatFault(beside, withCounts, { [chats]: withCounts }).run().action, 'opened', 'the broken twin: the name is on main');
});

test('the name is read in every part and however it is written in backticks, and one that is not exported counts', () => {
  for (const written of ['`ChatCounts`', '`<ChatCounts />`', '`ChatCounts()`', '`ChatCounts.draw`', '`const seen = ChatCounts(chat)`', `\`${chats}:ChatCounts\``, `${chats}#ChatCounts`, '``ChatCounts``', '\n```tsx\n<PlacePanel><ChatCounts /></PlacePanel>\n```\n']) {
    for (const part of ['wrong', 'fix', 'proof']) {
      assert.throws(chatFault({ [part]: `In \`${chats}\`, beside ${written}.` }).run, error => error.exitCode === 2 && /`ChatCounts`.*#900/.test(error.message), `${part}: ${written}`);
    }
  }
  assert.throws(chatFault(beside, `${listAlone}const ChatCounts = 1;\n`).run, error => error.exitCode === 2, 'a name the head does not export');
});

test('a fault whose fix proposes a name or a file no open pull request holds is filed', () => {
  assert.equal(chatFault({ fix: `Add \`ChatMarks\` to \`${chats}\`, tested in \`tests/chat-marks.test.mjs\`.` }).run().action, 'opened');
  assert.equal(chatFault(beside, `${listAlone}// ChatCounts comes later\nexport const ChatCountsOld = 1;\n`).run().action, 'opened', 'a comment or a longer name at the head is not the name');
  assert.equal(chatFault({ fix: 'Move ChatCounts, `needs-ChatCounts`, `ChatCounts.tsx` and `https://example.test/ChatCounts`; answer `undefined`, not `a list of chats`.' }, `${withCounts}const list = undefined;\n`).run().action, 'opened', 'prose, a longer name, a file, an address, a word of the language or of a sentence is no name');
});

test('a file a fix or a proof names is refused when only an open pull request adds it', () => {
  const pulls = [{ body: 'Adds it', files: ['tests/chat-counts.test.mjs'] }];
  for (const part of ['fix', 'proof']) {
    const { gh } = fakeGithub({}, { main: onMain, pulls });
    assert.throws(() => file(gh, { body: faultBody({ [part]: 'A case more in `tests/chat-counts.test.mjs`.' }) }), error => error.exitCode === 2 && /`tests\/chat-counts\.test\.mjs` is not on `main`: an open pull request holds it, #900/.test(error.message), part);
  }
});

test('a name main lacks beside a head that cannot be read is refused, to check by hand', () => {
  assert.throws(chatFault(beside, new Error('gh: Bad Gateway (HTTP 502)')).run, error => error.exitCode === 2 && /`ChatCounts`.*the head of #900 .*could not be read/.test(error.message));
});

test('what a brief names in backticks leaves out a fence\'s language, a heading, a platform method and a hyphenated name, and is read at once in a long run', () => {
  const found = text => namedIdentifiers(text).sort();
  assert.deepEqual(found('```json\n{ }\n```'), []);
  assert.deepEqual(found('`docs/testing.md#merge-queue`, `a/b.mjs#L12-L14`, `<button>`, `aria-label`, `npm run build`'), []);
  assert.deepEqual(found('`Badge.draw`, `await answer.json()`, `keptText(line)`, `building`'), ['Badge', 'building', 'keptText']);
  assert.deepEqual(found('A lone ` in one paragraph.\n\nThen `ChatCounts` in the next.'), ['ChatCounts']);
  for (const run of [`\`${'a.'.repeat(30000)}\``, '`'.repeat(60000), '```\n'.repeat(15000), '` a\n'.repeat(15000)]) {
    const started = performance.now();
    found(run);
    assert.ok(performance.now() - started < 1000, `a 60,000-character run of ${run.slice(0, 5)} is not read quadratically`);
  }
  assert.equal(chatFault({ fix: 'As `docs/testing.md#merge-queue` says.' }, 'merge', { [chats]: listAlone, 'docs/testing.md': '' }).run().action, 'opened', 'a heading is no name');
});

// CodeRabbit's review of #5497.
test('a name an import or a type gives, one beside backticks in a fence, and one anywhere in the body are read; a comment on main holds no code', () => {
  assert.deepEqual(namedIdentifiers('`import { Badge } from "./badge"`, `const mark: Mark = source`, `A List of chats`'), ['Badge', 'Mark']);
  assert.deepEqual(namedIdentifiers('```ChatCounts```'), ['ChatCounts'], 'a span of three backticks is no fence');
  assert.deepEqual(namedIdentifiers('```js\nconst snippet = "```";\nChatCounts();\n```\nThen `keptText`.'), ['ChatCounts', 'keptText'], 'backticks inside a line close no fence');
  const refused = error => error.exitCode === 2 && /`ChatCounts`.*#900/.test(error.message);
  assert.throws(chatFault({ home: 'About people: what was read.\n\n## Why\nIt stands beside `ChatCounts`.' }).run, refused, 'a part no fault needs');
  assert.throws(chatFault(beside, withCounts, { [chats]: `${listAlone}// ChatCounts comes later\n` }).run, refused, 'only a comment on main');
});

// #5903: the dispatcher reads only native blocked-by edges, so an order a brief's prose gives is made one, or refused.
// #5865's brief said "Build it after #5861", an open pull request: its session waited 175 minutes for that merge.
const openIssue = (more = {}) => ({ title: 'Split the list', body: '', labels: ['ready-for-agent'], state: 'open', comments: [], ...more });
const ordered = (fix, more = {}) => ({ body: faultBody({ fix }), ...more });

test('a fault whose fix names an open pull request is refused with exit code 2, naming it, though every file and name it mentions is on main', () => {
  for (const named of ['#901', '[#901](https://github.com/o/r/pull/901)', 'https://github.com/o/r/pull/901/files', 'o/r#901', '`#901`']) {
    const { gh, issues, calls } = fakeGithub({}, { main: { ...onMain, 'tests/settings-apps.spec.ts': '' }, ...twin });
    assert.throws(() => file(gh, ordered(`One file for each area behind \`KeyField\` (\`app/settings/apps/key-field.tsx\`). Build it after ${named}, which changes the shape of all three.`)), error => {
      assert.equal(error.exitCode, 2);
      assert.match(error.message, /#901 https:\/\/example\.test\/pull\/901/, named);
      assert.doesNotMatch(error.message, /#900/);
      assert.match(error.message, /comment on that pull request/);
      return true;
    });
    assert.deepEqual(issues, {}, 'nothing is filed');
    assert.ok(calls.every(({ args }) => !args.includes('--method')), 'no write');
  }
  const { gh } = fakeGithub({}, { main: onMain, ...twin });
  assert.throws(() => file(gh, ordered('Draw it as #901 does.')), error => error.exitCode === 2, 'named without an order too');
});

test('a fault built after an open issue lands on a ticket of its own, blocked by that issue before it is ready, which no other finding joins', () => {
  const { gh, issues, calls } = fakeGithub({ 412: openIssue(), 413: openIssue(), 414: openIssue({ state: 'closed' }) });
  const plain = file(gh, { title: 'Ready at once' });
  const filed = file(gh, ordered('Build it after #412, #413 and #414.'));
  assert.equal(filed.action, 'opened');
  assert.notEqual(filed.number, plain.number, 'not a line of the area\'s ticket');
  assert.deepEqual(issues[filed.number].blockedBy, [412, 413], 'an edge for each open issue');
  assert.deepEqual(issues[filed.number].labels, ['bug', 'area:apps', 'ready-for-agent']);
  assert.equal(lines(issues[filed.number].body).length, 1);
  const writes = calls.map(({ args }) => args.join(' ')).filter(line => line.includes(`--method POST repos/o/r/issues/${filed.number}/`)).map(line => line.match(/\/(\w+) --input/)[1]);
  assert.deepEqual(writes, ['comments', 'blocked_by', 'blocked_by', 'labels'], 'ready last');

  issues[plain.number].labels.push('building');
  const next = file(gh, { title: 'Another, ready at once' });
  assert.equal(next.action, 'opened', 'a finding that waits on nothing never joins a ticket that waits');
  assert.equal(issues[next.number].blockedBy, undefined);
  const other = file(gh, ordered('Build it after #412.', { title: 'Another that waits' }));
  assert.ok(![filed.number, next.number].includes(other.number), 'nor does another that waits');
  assert.equal(areas({ repository: 'o/r', gh }).find(({ name }) => name === 'area:apps').ticket.number, next.number, 'the areas list names the ticket open to new lines');

  issues[415] = openIssue();
  const again = file(gh, ordered('Build it after #412 and #415.'));
  assert.deepEqual([again.action, again.number], ['commented', filed.number], 'the same fault met again is a comment on its own ticket');
  assert.deepEqual(issues[filed.number].blockedBy, [412, 413, 415], 'with the edge it lacked');
  const unordered = file(gh);
  assert.deepEqual([unordered.action, unordered.number], ['commented', filed.number], 'and so is one met again without its order: it is never made ready beside it');
});

test('a ticket whose blocked-by edge could not be written is closed and never ready', () => {
  const { gh: working, issues } = fakeGithub({ 412: openIssue() });
  const gh = Object.assign((args, input) => {
    if (args.includes('POST') && args.some(arg => arg.endsWith('/blocked_by'))) throw new Error('HTTP 502: edge write failed');
    return working(args, input);
  }, { settle: working.settle });
  assert.throws(() => file(gh, ordered('Build it after #412.')), /edge write failed/);
  const [opened] = Object.entries(issues).filter(([number]) => number !== '412').map(([, issue]) => issue);
  assert.deepEqual([opened.state, opened.labels.includes('ready-for-agent')], ['closed', false]);
});

// CodeRabbit's late review of #5905.
test('a waiting fault met again whose new blocked-by edge could not be written leaves no ready ticket, and filing it again opens a blocked one', () => {
  const { gh: working, issues } = fakeGithub({ 412: openIssue(), 414: openIssue() });
  const first = file(working, ordered('Build it after #412.'));
  issues[412].state = 'closed';
  const gh = Object.assign((args, input) => {
    if (args.includes('POST') && args.some(arg => arg.endsWith('/blocked_by'))) throw new Error('HTTP 502: edge write failed');
    return working(args, input);
  }, { settle: working.settle });
  assert.throws(() => file(gh, ordered('Build it after #414.')), new RegExp(`#${first.number} .*was closed: file the finding again.*edge write failed`));
  assert.equal(issues[first.number].state, 'closed');
  const retried = file(working, ordered('Build it after #414.'));
  assert.deepEqual([retried.action, issues[retried.number].blockedBy], ['opened', [414]]);
});

test('a fault first filed without its order is taken off the ready ticket once it is filed with it, and a ticket left with no line is closed', () => {
  const { gh, issues } = fakeGithub({ 412: openIssue() });
  const alone = file(gh);
  const moved = file(gh, ordered('Build it after #412.'));
  assert.notEqual(moved.number, alone.number);
  assert.equal(issues[alone.number].state, 'closed', 'its one line moved');
  assert.match(issues[alone.number].comments.at(-1), new RegExp(`moved to #${moved.number}`));

  const shared = file(gh, { title: 'Stays ready' });
  file(gh, { title: 'Comes to wait' });
  const waiting = file(gh, ordered('Build it after #412.', { title: 'Comes to wait' }));
  assert.equal(issues[shared.number].state, 'open');
  assert.deepEqual(lines(issues[shared.number].body), ['- [ ] Stays ready — from review thread https://example.test/pr/5#r1']);
  assert.match(issues[shared.number].body, /## Hermes charter/, 'the rest of the ticket is kept');
  assert.deepEqual(issues[waiting.number].blockedBy, [412]);

  const building = file(gh, { title: 'A session has it' });
  issues[building.number].labels.push('building');
  const before = JSON.stringify(issues[building.number]);
  file(gh, ordered('Build it after #412.', { title: 'A session has it' }));
  assert.equal(JSON.stringify(issues[building.number]), before, 'a ticket a session has is never written');
});

test('a fault whose fix names only closed issues, merged pull requests or a number GitHub does not have is filed as before, and so is one that names an open issue without an order', () => {
  const { gh, issues } = fakeGithub({ 412: openIssue({ state: 'closed' }), 413: openIssue({ state: 'closed', pull: true }), 414: openIssue() });
  const first = file(gh, { title: 'The first' });
  for (const [n, fix] of ['Build it after #412 and #413, as `#999999` is drawn.', 'Draw it as #414 asks.', 'Build it after other/repo#414.'].entries()) {
    const filed = file(gh, ordered(fix, { title: `Finding ${n}` }));
    assert.deepEqual([filed.action, filed.number], ['added', first.number], fix);
  }
  assert.equal(issues[first.number].blockedBy, undefined);
});

test('an issue that cannot be read files nothing', () => {
  const { gh: working, issues } = fakeGithub({ 412: openIssue() });
  const gh = Object.assign((args, input) => {
    if (args.join(' ') === 'api repos/o/r/issues/412') throw new Error('HTTP 502: read failed');
    return working(args, input);
  }, { settle: working.settle });
  assert.throws(() => file(gh, ordered('Build it after #412.')), /read failed/);
  assert.deepEqual(Object.keys(issues), ['412']);
});

test('an order is read however a fix words it, and words that give none are not one', () => {
  const after = text => orderedAfter(text, 'o/r');
  for (const text of ['Build it after #412.', 'Built **after** `#412`, which moves it.', 'After the pull request of #412 lands, split it.', 'after [the split](https://github.com/o/r/issues/412#issuecomment-5)', 'Once #412 is closed, split it.', 'Do not build it until #412 merges.', 'Do not build it before #412 merges.', 'It waits on #412.', 'Wait for issue #412.', 'Blocked by: #412', 'It depends on #412.', 'This needs #412.', 'Built on top of #412.', '#412 must land first.', 'Build #412 first.', '#412 is merged before this.',
    'Build it after the fix for #412.', 'Build it after the shape change in #412.', 'Once the shape change (#412) is merged, split it.', 'Build it after (#412).', 'Blocked-by: #412', 'Build it after: #412', 'Build it following #412.', 'Stacked on #412.', '#412 is a prerequisite.', 'Prerequisite: #412', 'It requires the new helper from #412.', 'Land #412 before starting this.', 'Do not start until after #412 merges.', 'It is not safe yet and needs #412.']) {
    assert.deepEqual(after(text), [412], text);
  }
  assert.deepEqual(after('Build it after #412 (the split), #413 and the work of #414, as #415 asks.'), [412, 413, 414]);
  for (const text of ['Draw it as #412 asks.', 'Keep the focus after a save, as #412 asks.', 'It runs after the merge (#412).', 'It does not depend on #412.', 'It need not wait for #412.', 'It is not blocked by #412.', 'As it was before #412.', 'After docs/a.md#412 is read.', 'Build it after other/repo#412.', 'Colour it `#12ab00` after that.',
    'Draw it as #412 does for the first row.', 'Reuse the helper #412 added to the first column.', 'It does not have to wait for #412.', 'Do not wait until #412 merges.', 'Do it now, not after #412.', 'Never build it on top of #412.', 'It no longer depends on #412.', 'Do not wait for #412 before building this.', 'Do not wait for #412, #413 and #414 before building this.', 'It does not have to wait for #412 or #413 before starting.']) {
    assert.deepEqual(after(text), [], text);
  }
  // A fault holds 65,536 characters at most. The processor time is read, not the clock, which a busy runner stretches.
  for (const run of ['#1, ', '#1 and ', '#1 is ', 'after the ', 'not a word ', 'until wait ', 'needs ', '[(', 'x']) {
    const text = `after ${run.repeat(Math.ceil(65536 / run.length))}`;
    const before = process.cpuUsage();
    after(text);
    const { user, system } = process.cpuUsage(before);
    assert.ok(user + system < 1_000_000, `65,536 characters of ${JSON.stringify(run)} are not read quadratically`);
  }
});
