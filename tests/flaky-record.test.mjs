import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import {
  alsoRecords, countsFrom, dueIssue, fixClosedAt, flakyTests, issueOf, issuePlans, issueTitle, ledgerEntries, movedMarker, recordingIssue, retriedTitle, retryMarker, withoutMovedMarker,
} from '../scripts/flaky-record.mjs';
import { LEDGER_LABEL, entriesOf, ledgerComments, uniqueEntries } from '../scripts/flaky-ledger.mjs';
import { withStamp } from '../scripts/flaky-shape.mjs';
import { fakeGitHub } from './fake-github.mjs';

// A browser test that failed and then passed on CI's one retry is a recording, made on main and in the merge queue only
// (#1220). Every recording goes to the flaky test ledger, and a test gets an issue only when it is work (#2902): 3 recordings
// within 7 days, or a recording within 7 days of a fix's close. The pure rules are tested here; the `record` command runs
// with a stand-in `gh` that keeps issues, comments and labels as GitHub does (tests/fake-github.mjs).
const DAY = 24 * 60 * 60 * 1000;
const result = (status, message) => ({ status, ...(message ? { error: { message } } : {}) });
const spec = (title, status, results, line = 4) => ({ title, line, ok: status !== 'unexpected', tests: [{ status, results }] });
const passed = spec('home opens', 'expected', [result('passed')], 8);
const flaky = spec('a card is archived', 'flaky', [result('failed', '\u001b[31mError: expect(locator).toBeVisible() failed\u001b[39m\n\nLocator: getByRole(\'alert\')'), result('passed')], 12);
const broken = spec('a card is moved', 'unexpected', [result('failed', 'Error: timed out'), result('failed', 'Error: timed out')], 20);
const report = (...specs) => ({ suites: [{ title: 'board.spec.ts', file: 'board.spec.ts', specs: [], suites: [
  { title: 'archive', file: 'board.spec.ts', specs, suites: [] },
] }] });
const TITLE = 'Flaky browser test: board.spec.ts › archive › a card is archived';

test('a run with no test passed on its retry records nothing, and a test that failed outright is not recorded here', () => {
  assert.deepEqual(flakyTests([{ shard: '1', report: report(passed) }]), []);
  assert.deepEqual(flakyTests([{ shard: '2', report: report(passed, broken) }]), []);
  assert.deepEqual(flakyTests([]), []);
});

test('a test that passed on its retry is named by its file and title, with its shard and its failure\'s first line', () => {
  assert.deepEqual(flakyTests([{ shard: '3', report: report(passed, flaky, broken) }]), [{
    name: 'board.spec.ts › archive › a card is archived',
    where: 'board.spec.ts:12',
    shards: [{ shard: '3', failure: 'Error: expect(locator).toBeVisible() failed' }],
  }]);
});

test('the same test in two shards is one record naming both', () => {
  const records = flakyTests([{ shard: '4', report: report(flaky) }, { shard: '1', report: report(passed) }, { shard: '7', report: report(flaky) }]);
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].shards.map(item => item.shard), ['4', '7']);
});

test('a recording is titled with the test\'s file and name; its comment holds the run, each shard and the failure', () => {
  const [record] = flakyTests([{ shard: '3', report: report(flaky) }]);
  const issue = issueOf(record, { runUrl: 'https://github.com/o/r/actions/runs/9', sha: 'abc1234' });
  assert.equal(issue.title, TITLE);
  assert.match(issue.comment, /actions\/runs\/9\b/);
  assert.match(issue.comment, /abc1234/);
  assert.match(issue.comment, /shard 3/);
  assert.match(issue.comment, /Error: expect\(locator\)\.toBeVisible\(\) failed/);
  assert.equal(retriedTitle(issue.comment), TITLE, 'and names its test in a hidden line, as an issue may record several (#2960)');
  assert.equal(retriedTitle(retryMarker('a --> b `c`')), 'a --> b `c`');
  assert.equal(retriedTitle('Passed only on its retry at a ([run](u)):'), undefined);
  // #2989's review: a failure line that holds another test's marker does not name that test; the last line does.
  const other = 'Flaky browser test: board.spec.ts › archive › another';
  const tricky = spec('a card is archived', 'flaky', [result('failed', `Error: saw ${retryMarker(other)}`), result('passed')], 12);
  const [trickyRecord] = flakyTests([{ shard: '3', report: report(tricky) }]);
  assert.equal(retriedTitle(issueOf(trickyRecord, { sha: 'a', runUrl: 'u' }).comment), TITLE);
  assert.equal(retriedTitle(`${retryMarker(TITLE)}\n\nmore text after it`), undefined, 'a marker not on the last line is none');
});

test('a name too long for a GitHub title is cut the same way every time', () => {
  const long = spec('x'.repeat(300), 'flaky', [result('failed', 'Error: boom'), result('passed')]);
  const [record] = flakyTests([{ shard: '1', report: report(long) }]);
  const title = issueOf(record, { sha: 'a', runUrl: 'u' }).title;
  assert.equal(title.length, 256);
  assert.ok(title.startsWith('Flaky browser test: board.spec.ts › archive › xxx') && title.endsWith('…'));
  // #2989's review: a cut never splits a character in two, so the title encodes and its comment names it.
  for (const pad of [207, 208, 209]) {
    const emoji = spec(`${'x'.repeat(pad)}😀tail`, 'flaky', [result('failed', 'Error: boom'), result('passed')]);
    const [emojiRecord] = flakyTests([{ shard: '1', report: report(emoji) }]);
    const issue = issueOf(emojiRecord, { sha: 'a', runUrl: 'u' });
    assert.ok(issue.title.length <= 256 && issue.title.endsWith('…'), issue.title.length);
    assert.equal(issue.title, issue.title.toWellFormed(), `no half character at ${pad}`);
    assert.equal(retriedTitle(issue.comment), issue.title);
  }
  const broken = spec('half \uD83D a character', 'flaky', [result('failed', 'Error: boom'), result('passed')]);
  const [brokenRecord] = flakyTests([{ shard: '1', report: report(broken) }]);
  assert.equal(retriedTitle(issueOf(brokenRecord, { sha: 'a', runUrl: 'u' }).comment), issueTitle('board.spec.ts › archive › half \uD83D a character'), 'a name with half a character is made whole the same way everywhere');
});

// ---- the ledger's text ----

test('the ledger\'s comment is readable and gives back its recordings, a failure that holds --> or a backtick included', () => {
  const entries = [{ key: 'run/1 t', title: TITLE, where: 'board.spec.ts:12', at: Date.parse('2026-12-12T10:00:00Z'), sha: 'abc1234', run: 'https://github.com/o/r/actions/runs/1', shards: [{ shard: '3', failure: 'Error: a --> b `c` <d>' }] }];
  const [body] = ledgerComments(entries);
  assert.match(body, /2026-12-12 10:00 UTC, `abc1234` \(\[run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/1\)\): `board\.spec\.ts › archive › a card is archived`/);
  assert.match(body, /shard 3: `Error: a --> b 'c' <d>`/);
  assert.deepEqual(entriesOf(body), entries);
  assert.deepEqual(entriesOf('a person\'s comment'), []);
  assert.deepEqual(entriesOf('<!-- flaky-ledger: not json -->'), []);
});

test('a run with many recordings is written as several comments under GitHub\'s limit, and a recording written twice counts once', () => {
  const entries = Array.from({ length: 400 }, (_, n) => ({ key: `k${n}`, title: `${TITLE} ${n}`, at: n, sha: 's', run: 'r', shards: [{ shard: '1', failure: 'x'.repeat(200) }] }));
  const bodies = ledgerComments(entries);
  assert.ok(bodies.length > 1);
  for (const body of bodies) assert.ok(body.length <= 65536, String(body.length));
  assert.equal(uniqueEntries(bodies.flatMap(entriesOf)).length, 400);
  assert.equal(uniqueEntries([...entries, ...entries]).length, 400);
});

// ---- one test, one issue (#2544), open or closed (#2902) ----

const titleA = 'Flaky browser test: plan-board-checklists.spec.ts › a Member adds checklists … in English';
const titleB = 'Flaky browser test: plan-board-checklists.spec.ts › a Member adds checklists … in Arabic';
const issue = (number, title, body = '', extra = {}) => ({ number, title, body, ...extra });
const alsoList = (...titles) => `A diagnosis.\n\n## Also records\n${titles.map(title => `- ${title} (#1374)`).join('\n')}\n\n## Notes\n- ${titleB}\n`;

test('a test whose title matches an issue is recorded on that issue', () => {
  assert.equal(recordingIssue(titleA, [issue(7, 'Flaky browser test: other'), issue(9, titleA)]), 9);
});

test('a title found only in another issue\'s "Also records" list is recorded on that issue, with or without the "(#n)" and with CRLF', () => {
  const open = [issue(3, titleA, alsoList(titleB)), issue(5, 'Flaky browser test: other')];
  assert.equal(recordingIssue(titleB, open), 3);
  assert.equal(recordingIssue(titleB, [issue(3, titleA, `## Also records\r\n- ${titleB}\r\n`)]), 3);
  assert.deepEqual(alsoRecords(alsoList(titleB)), [`${titleB} (#1374)`, titleB]);
});

test('a title in neither a title nor a list has no issue; a title only under another heading is not recorded', () => {
  assert.equal(recordingIssue('Flaky browser test: new', [issue(3, titleA, alsoList(titleB))]), undefined);
  assert.equal(recordingIssue(titleB, [issue(3, titleA, `## Notes\n- ${titleB}\n\n## Also records\n- other\n`)]), undefined);
  assert.equal(recordingIssue(titleB, [issue(3, titleA, null), { number: 4, title: 'x' }]), undefined);
  assert.equal(recordingIssue(titleB, []), undefined);
});

test('a title that matches one issue\'s title and another\'s list goes to the title match, and of several the oldest wins', () => {
  assert.equal(recordingIssue(titleB, [issue(2, titleA, alsoList(titleB)), issue(8, titleB)]), 8);
  assert.equal(recordingIssue(titleB, [issue(8, titleA, alsoList(titleB)), issue(2, 'Flaky browser test: z', alsoList(titleB))]), 2);
});

test('an open issue wins over a closed one, a closed one over a duplicate, and a closed issue is still the test\'s own (#2902)', () => {
  const closed = extra => ({ state: 'closed', state_reason: 'completed', ...extra });
  assert.equal(recordingIssue(titleA, [issue(2, titleA, '', closed()), issue(9, titleA, '', { state: 'open' })]), 9);
  assert.equal(recordingIssue(titleA, [issue(2, titleA, '', closed()), issue(5, titleA, '', closed({ state_reason: 'not_planned' }))]), 2);
  assert.equal(recordingIssue(titleB, [issue(4, titleB, '', closed({ state_reason: 'duplicate' })), issue(6, titleA, alsoList(titleB), closed())]), 6, 'a duplicate\'s test belongs to the issue whose list holds it');
  assert.equal(recordingIssue(titleB, [issue(4, titleB, '', closed({ state_reason: 'duplicate' }))]), 4, 'and when no list holds it, the duplicate is still better than a fresh issue');
});

// ---- when a recording is work: the rules ----

const now = Date.parse('2026-12-12T12:00:00Z');
const entry = (daysAgo, title = TITLE, n = daysAgo) => ({ key: `r${n} ${title}`, title, at: now - daysAgo * DAY, sha: 'abc', run: `https://github.com/o/r/actions/runs/${n}`, shards: [{ shard: '1', failure: 'Error: boom' }] });

test('a first and a second recording within 7 days are no work; the third opens an issue naming the three', () => {
  assert.deepEqual(issuePlans({ entries: [entry(1)], issues: [], now }), []);
  assert.deepEqual(issuePlans({ entries: [entry(1), entry(0.5)], issues: [], now }), []);
  assert.deepEqual(issuePlans({ entries: [entry(9), entry(8), entry(1)], issues: [], now }), [], 'three in 14 days, but not in 7');
  const [plan] = issuePlans({ entries: [entry(6), entry(1), entry(0)], issues: [], now });
  assert.equal(plan.action, 'open');
  assert.equal(plan.recordings.length, 3);
  const fields = dueIssue({ title: plan.title, recordings: plan.recordings, ledger: 40 });
  assert.deepEqual(fields.labels, ['flaky', 'ready-for-agent']);
  assert.match(fields.body, /^Shape: unknown$/m);
  assert.match(fields.body, /3 times within 7 days/);
  assert.match(fields.body, /\(#40\)/);
  assert.equal(fields.body.match(/actions\/runs\/\d+/g).length, 3, 'it names the three recordings');
  assert.doesNotMatch(fields.body, /needs-triage|needs-info/);
});

test('a due test with an issue reopens it, or readies an open one nobody holds; one somebody holds is left to them', () => {
  const three = [entry(3), entry(2), entry(1)];
  const closed = { number: 5, title: TITLE, body: '', state: 'closed', state_reason: 'not_planned', closed_at: new Date(now - 4 * DAY).toISOString(), labels: ['flaky'] };
  assert.deepEqual(issuePlans({ entries: three, issues: [closed], now }).map(plan => [plan.action, plan.issue, plan.reason]), [['reopen', 5, 'due']]);
  const open = { number: 5, title: TITLE, body: '', state: 'open', labels: ['flaky', 'needs-triage'] };
  assert.deepEqual(issuePlans({ entries: three, issues: [open], now }).map(plan => [plan.action, plan.issue]), [['ready', 5]]);
  for (const label of ['ready-for-agent', 'ready-for-human', 'priority:p2']) {
    assert.deepEqual(issuePlans({ entries: three, issues: [{ ...open, labels: ['flaky', label] }], now }), [], label);
  }
});

test('a person\'s close counts the recordings after it; the one-time move\'s close counts them all', () => {
  const closedAt = new Date(now - 2 * DAY).toISOString();
  const closed = { number: 5, title: TITLE, body: '', state: 'closed', state_reason: 'not_planned', closed_at: closedAt, labels: ['flaky'] };
  const three = [entry(3), entry(2.5), entry(1)];
  assert.deepEqual(issuePlans({ entries: three, issues: [closed], now }), [], 'two came before the close');
  const moved = { ...closed, body: `text\n\n${movedMarker(Date.parse(closedAt) - 5000)}\n` };
  assert.equal(countsFrom(moved), -Infinity);
  assert.equal(countsFrom(closed), Date.parse(closedAt));
  assert.equal(countsFrom({ ...moved, closed_at: new Date(now).toISOString() }), now, 'a later close by a person, after it was reopened, counts again');
  assert.deepEqual(issuePlans({ entries: three, issues: [moved], now }).map(plan => plan.action), ['reopen']);
  // #2960: a person's close soon after the move is their own, even if the marker were still there.
  assert.equal(countsFrom({ ...moved, state_reason: 'completed' }), Date.parse(closedAt));
  assert.equal(withoutMovedMarker(moved.body), 'text\n');
  assert.equal(withoutMovedMarker('no marker'), undefined);
});

test('record: reopening an issue the move closed takes the marker out, so a fix soon after counts from its own close (#2960)', t => {
  const movedAt = Date.now() - 10 * 60 * 1000;
  const github = fakeGitHub(t, { issues: [
    { number: 52, title: TITLE, body: `text\n\n${movedMarker(movedAt)}\n`, state: 'closed', state_reason: 'not_planned', closed_at: new Date(movedAt + 2000).toISOString(), labels: ['flaky'] },
    ledgerWith(3, 2),
  ] });
  record(github, shardsFolder(t), 9);
  assert.equal(github.issue(52).state, 'open');
  assert.doesNotMatch(github.issue(52).body, /flaky-ledger-moved/);
  const calls = github.calls().map(call => call.join(' '));
  const reread = calls.findIndex(call => call === 'api repos/o/r/issues/52 --jq .body');
  assert.ok(reread >= 0 && reread < calls.findIndex(call => call.startsWith('api --method PATCH repos/o/r/issues/52')), 'the body is read again just before the marker is taken out, so a person\'s edit since is kept');
});

test('record: a ledger comment counts only when the workflow\'s bot wrote it, so a person\'s look-alike makes no test due (#2960)', t => {
  const forged = ledgerWith(3, 2);
  forged.comments = forged.comments.map(comment => ({ ...comment, user: 'someone' }));
  const github = fakeGitHub(t, { issues: [forged] });
  record(github, shardsFolder(t), 9);
  assert.deepEqual(testIssues(github), [], 'two forged recordings and this run\'s one are not three');
  const genuine = fakeGitHub(t, { issues: [ledgerWith(3, 2)] });
  record(genuine, shardsFolder(t), 9);
  assert.equal(testIssues(genuine).length, 1, 'the same two written by the bot are');
});

test('a recording within 7 days of a fix\'s close reopens the issue at once; after 7 days it counts in the ledger like any other', () => {
  const fixed = (daysAgo, extra = {}) => ({ number: 5, title: TITLE, body: withStamp('text\n\nShape: test wait', new Date(now - daysAgo * DAY).toISOString()), state: 'closed', state_reason: 'completed', closed_at: new Date(now - daysAgo * DAY).toISOString(), labels: ['flaky'], ...extra });
  const [plan] = issuePlans({ entries: [entry(1)], issues: [fixed(3)], now });
  assert.deepEqual([plan.action, plan.reason, plan.issue, plan.recordings.length], ['reopen', 'fix', 5, 1]);
  assert.deepEqual(issuePlans({ entries: [entry(4)], issues: [fixed(3)], now }), [], 'a recording before the fix is the fault it fixed');
  assert.deepEqual(issuePlans({ entries: [entry(1)], issues: [fixed(10)], now }), [], 'after 7 days one recording is no work');
  assert.deepEqual(issuePlans({ entries: [entry(11), entry(1), entry(0.5)], issues: [fixed(10)], now }), [], 'nor two after the close, the one before it not counted');
  assert.deepEqual(issuePlans({ entries: [entry(1), entry(0.7), entry(0.5)], issues: [fixed(10)], now }).map(item => [item.action, item.reason]), [['reopen', 'due']]);
  assert.equal(fixClosedAt(fixed(3, { body: 'no stamp' })), undefined, 'a close as completed with no stamp (the old sweep\'s) is no fix');
  assert.deepEqual(issuePlans({ entries: [entry(1)], issues: [fixed(3, { body: 'no stamp' })], now }), []);
  assert.equal(fixClosedAt(fixed(3, { state_reason: 'not_planned' })), undefined);
});

// #3529: its fix (d74e5f9) closed it at 19:53:24; run 49889399089 began at 19:50:38 on 20cc270, the commit before the fix, its
// test passed only on its retry, and its recorder ran at 20:11, after the close, so the issue was reopened though the run
// never held the fix. A stamp that names the fix's commit reopens only on a recording whose commit holds it.
test('a recording after a fix\'s close reopens the issue only when its commit holds the fix; a stamp with no commit, or a commit GitHub cannot compare, counts as before', () => {
  const fix = 'd74e5f97f3c0e4fcdf6e613c05fcf2142f66920a';
  const fixed = { number: 5, title: TITLE, body: withStamp('text\n\nShape: render or timer', new Date(now - 3 * DAY).toISOString(), { commit: fix, pr: 3552 }), state: 'closed', state_reason: 'completed', closed_at: new Date(now - 3 * DAY).toISOString(), labels: ['flaky'] };
  const on = (sha, n) => ({ ...entry(1, TITLE, n), sha });
  const asked = [];
  const holds = { '727ddea': true, [fix]: true, '20cc270': false };
  const contains = (commit, sha) => { asked.push([commit, sha]); return holds[sha]; };
  assert.deepEqual(issuePlans({ entries: [on('20cc270', 1)], issues: [fixed], now, contains }), [], 'a run begun before the fix ran the code it replaced');
  assert.deepEqual(asked, [[fix, '20cc270']]);
  const [after] = issuePlans({ entries: [on('20cc270', 1), on('727ddea', 2)], issues: [fixed], now, contains });
  assert.deepEqual([after.action, after.reason, after.recordings.map(item => item.sha)], ['reopen', 'fix', ['727ddea']], 'a run on a later commit held the fix, so it did not hold');
  assert.equal(issuePlans({ entries: [on(fix, 3)], issues: [fixed], now, contains })[0]?.reason, 'fix', 'the fix\'s own commit, as the merge queue ran it, holds it');
  assert.equal(issuePlans({ entries: [on('unknown', 4)], issues: [fixed], now, contains })[0]?.reason, 'fix', 'a commit GitHub cannot compare counts, so a fault is never hidden');
  const old = { ...fixed, body: withStamp('text\n\nShape: render or timer', new Date(now - 3 * DAY).toISOString()) };
  asked.length = 0;
  assert.equal(issuePlans({ entries: [on('20cc270', 1)], issues: [old], now, contains })[0]?.reason, 'fix', 'a stamp of before, with no commit, counts by time');
  const tip = { ...fixed, body: fixed.body.replace(/ by #3552$/m, '') };
  assert.equal(issuePlans({ entries: [on('20cc270', 1)], issues: [tip], now, contains })[0]?.reason, 'fix', 'a stamp naming a commit with no pull request (the tip, #3660) counts by time');
  assert.deepEqual(asked, [], 'and asks nothing');
});

// #2466: its fix closed it at 2026-12-11T23:12:08Z, the old watch reopened it in `needs-info` at once, and at 08:55 the
// recorder readied it on 12 recordings, the last at 17:13 the day before, all from before the fix's close (#2927).
test('an open issue whose body carries a Fix closed stamp counts only the recordings after it, as a closed one counts after its close', () => {
  const at = Date.parse('2026-12-12T08:55:00Z');
  const fixAt = '2026-12-11T23:12:08Z';
  const reopened = { number: 2466, title: TITLE, body: withStamp('`conversation-link.spec.ts:40` failed and then passed on CI\'s one retry.\n\nShape: test wait', fixAt), state: 'open', labels: ['flaky', 'needs-info'] };
  const last = Date.parse('2026-12-11T17:13:00Z');
  const before = Array.from({ length: 12 }, (_, n) => ({ ...entry(0, TITLE, n + 1), at: last - n * 4 * 60 * 60 * 1000 }));
  assert.deepEqual(issuePlans({ entries: before, issues: [reopened], now: at }), [], '12 recordings before the fix\'s close do not ready it');
  const after = [1, 2, 3].map(n => ({ ...entry(0, TITLE, 100 + n), at: Date.parse(fixAt) + n * 60 * 60 * 1000 }));
  const [plan] = issuePlans({ entries: [...before, ...after], issues: [reopened], now: at });
  assert.deepEqual([plan.action, plan.issue, plan.recordings.length], ['ready', 2466, 3], 'three after it do, and only those three are named');
  assert.deepEqual(issuePlans({ entries: before, issues: [{ ...reopened, body: 'no stamp' }], now: at }).map(item => item.action), ['ready'], 'an open issue with no stamp counts them all, as before');
});

test('two tests one issue records are one plan for it', () => {
  const both = [entry(1, titleA, 1), entry(0.5, titleA, 2), entry(0.2, titleA, 3), entry(0.1, titleB, 4), entry(0.05, titleB, 5), entry(0.01, titleB, 6)];
  const closed = { number: 3, title: titleA, body: alsoList(titleB), state: 'closed', state_reason: 'not_planned', closed_at: new Date(now - 9 * DAY).toISOString(), labels: ['flaky'] };
  const plans = issuePlans({ entries: both, issues: [closed], now });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].recordings.length, 6);
});

// ---- the command, with a stand-in `gh` ----

const shardsFolder = (t, specs = [flaky]) => {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-flaky-record-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  mkdirSync(join(folder, 'browser-times-2'));
  writeFileSync(join(folder, 'browser-times-2', 'times.json'), JSON.stringify(report(...specs)));
  mkdirSync(join(folder, 'browser-times-6'));
  writeFileSync(join(folder, 'browser-times-6', 'times.json'), 'not json');
  mkdirSync(join(folder, 'browser-times-8')); // a shard killed before its report
  return folder;
};
const args = (folder, run) => [resolve('scripts/flaky-record.mjs'), 'record', folder, 'abc1234', `https://github.com/o/r/actions/runs/${run}`];
const record = (github, folder, run, env = {}) => {
  const out = spawnSync(process.execPath, args(folder, run), { encoding: 'utf8', env: { ...process.env, ...github.env, ...env } });
  assert.equal(out.status, 0, out.stdout + out.stderr);
  return out.stdout;
};
const ledgerIssues = github => github.state().issues.filter(item => item.labels.includes(LEDGER_LABEL));
const ledgerRecordings = github => uniqueEntries(ledgerIssues(github).flatMap(item => item.comments.flatMap(comment => entriesOf(comment.body))));
const testIssues = github => github.state().issues.filter(item => !item.labels.includes(LEDGER_LABEL));
/** A ledger as an earlier run left it, with recordings of the given days ago. */
const ledgerWith = (...daysAgo) => ({
  number: 40, title: 'Flaky test ledger', state: 'closed', state_reason: 'not_planned', labels: [LEDGER_LABEL],
  comments: daysAgo.map((days, n) => ({ body: ledgerComments([{ ...entry(0, TITLE, `old${n}`), at: Date.now() - days * DAY }])[0], created_at: new Date(Date.now() - days * DAY).toISOString() })),
});

test('record: the first and second recordings go to one closed ledger and open no issue; the third opens one, flaky and ready-for-agent, naming the three', t => {
  const github = fakeGitHub(t);
  const folder = shardsFolder(t);
  record(github, folder, 1);
  assert.equal(ledgerIssues(github).length, 1, 'the run opened the ledger');
  const [ledger] = ledgerIssues(github);
  assert.equal(ledger.state, 'closed', 'the ledger is no open work');
  assert.deepEqual(testIssues(github), []);
  record(github, folder, 2);
  assert.deepEqual(testIssues(github), [], 'two recordings are no work yet');
  assert.equal(ledgerIssues(github).length, 1, 'the second run writes to the same ledger');
  assert.deepEqual(ledgerRecordings(github).map(item => item.run), ['https://github.com/o/r/actions/runs/1', 'https://github.com/o/r/actions/runs/2']);
  assert.deepEqual(ledgerRecordings(github)[0].shards, [{ shard: '2', failure: 'Error: expect(locator).toBeVisible() failed' }], 'with its shard and the first line of its failure');
  const out = record(github, folder, 3);
  const opened = testIssues(github);
  assert.equal(opened.length, 1, out);
  assert.equal(opened[0].title, TITLE);
  assert.deepEqual(opened[0].labels.sort(), ['flaky', 'ready-for-agent']);
  for (const run of [1, 2, 3]) assert.match(opened[0].body, new RegExp(`actions/runs/${run}\\)`), `names run ${run}`);
  assert.match(opened[0].body, new RegExp(`#${ledger.number}\\b`), 'and the ledger');
  record(github, folder, 4);
  assert.equal(testIssues(github).length, 1, 'a fourth recording opens no second issue');
  assert.equal(testIssues(github)[0].comments.length, 1, 'it is commented on the open issue, as before');
  assert.match(testIssues(github)[0].comments[0].body, /^Passed only on its retry at abc1234 \(\[run\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/4\)\)/);
});

test('record: a due test whose issue is closed, by its title or by an "Also records" line, reopens that issue and opens none', t => {
  for (const [title, body] of [[TITLE, ''], ['Flaky browser test: the merged one', `## Also records\n- ${TITLE} (#77)\n`]]) {
    const github = fakeGitHub(t, { issues: [
      { number: 12, title, body, state: 'closed', state_reason: 'not_planned', closed_at: new Date(Date.now() - 20 * DAY).toISOString(), labels: ['flaky', 'needs-info'] },
      ledgerWith(3, 2),
    ] });
    record(github, shardsFolder(t), 9);
    assert.equal(testIssues(github).length, 1, 'no fresh issue');
    const reopened = github.issue(12);
    assert.equal(reopened.state, 'open');
    assert.deepEqual(reopened.labels.sort(), ['flaky', 'ready-for-agent'], 'ready-for-agent, never needs-info or needs-triage');
    assert.equal(reopened.comments.length, 1);
    assert.match(reopened.comments[0].body, /3 times within 7 days/);
  }
});

test('record: a recording within 7 days of a fix\'s close reopens the issue as ready-for-agent with one comment; after 7 days it only counts', t => {
  const fixed = daysAgo => ({ number: 12, title: TITLE, body: withStamp('text\n\nShape: test wait', new Date(Date.now() - daysAgo * DAY).toISOString()), state: 'closed', state_reason: 'completed', closed_at: new Date(Date.now() - daysAgo * DAY).toISOString(), labels: ['flaky', 'priority:p1'] });
  const soon = fakeGitHub(t, { issues: [fixed(2)] });
  record(soon, shardsFolder(t), 1);
  const reopened = soon.issue(12);
  assert.equal(reopened.state, 'open');
  assert.deepEqual(reopened.labels.sort(), ['flaky', 'priority:p1', 'ready-for-agent']);
  assert.equal(reopened.comments.length, 1);
  assert.match(reopened.comments[0].body, /the fix did not hold/);
  assert.match(reopened.comments[0].body, /actions\/runs\/1\)/);
  record(soon, shardsFolder(t), 2);
  assert.equal(soon.issue(12).comments.length, 2, 'the next recording is a plain comment on the open issue: no second reopen');
  assert.doesNotMatch(soon.issue(12).comments[1].body, /did not hold/);

  const later = fakeGitHub(t, { issues: [fixed(8)] });
  record(later, shardsFolder(t), 1);
  assert.equal(later.issue(12).state, 'closed', 'after 7 days a recording is counted in the ledger, not acted on');
  assert.equal(later.issue(12).comments.length, 0);
  assert.equal(ledgerRecordings(later).length, 1);
});

test('record: a recording after a fix\'s close on a commit before the fix leaves the issue closed; on one after it, reopens it (#3529)', t => {
  const fix = 'd74e5f97f3c0e4fcdf6e613c05fcf2142f66920a';
  const fixed = { number: 12, title: TITLE, body: withStamp('text\n\nShape: render or timer', new Date(Date.now() - DAY).toISOString(), { commit: fix, pr: 3552 }), state: 'closed', state_reason: 'completed', closed_at: new Date(Date.now() - DAY).toISOString(), labels: ['flaky'] };
  const github = fakeGitHub(t, { issues: [fixed], compares: { [`${fix}...abc1234`]: 'behind' } });
  record(github, shardsFolder(t), 1);
  assert.equal(github.issue(12).state, 'closed', 'the run never held the fix');
  assert.equal(ledgerRecordings(github).length, 1, 'its recording is still in the ledger');
  const held = fakeGitHub(t, { issues: [fixed], compares: { [`${fix}...abc1234`]: 'ahead' } });
  record(held, shardsFolder(t), 1);
  assert.equal(held.issue(12).state, 'open');
  assert.match(held.issue(12).comments[0].body, /the fix did not hold/);
  const unknown = fakeGitHub(t, { issues: [fixed] });
  record(unknown, shardsFolder(t), 1);
  assert.equal(unknown.issue(12).state, 'open', 'a compare GitHub cannot answer reopens it, so a fault is never hidden');
});

test('record: two runs recording at once lose no recording, even when both open the ledger', async t => {
  const github = fakeGitHub(t);
  const folder = shardsFolder(t);
  const run = n => new Promise((done, fail) => {
    const child = spawn(process.execPath, args(folder, n), { env: { ...process.env, ...github.env } });
    let out = '';
    child.stdout.on('data', chunk => { out += chunk; });
    child.on('error', fail);
    child.on('exit', code => (code === 0 ? done(out) : fail(new Error(`run ${n} exited ${code}: ${out}`))));
  });
  await Promise.all([1, 2, 3, 4].map(run));
  assert.deepEqual(ledgerRecordings(github).map(item => item.run).sort(), [1, 2, 3, 4].map(n => `https://github.com/o/r/actions/runs/${n}`));
  const open = testIssues(github).filter(item => item.state === 'open');
  assert.equal(open.length, 1, 'the due test has one open issue, a twin opened at the same time closing as its duplicate');
  for (const twin of testIssues(github).filter(item => item.state === 'closed')) assert.equal(twin.state_reason, 'duplicate');
});

test('record: a run with no flaky test reads nothing and writes nothing', t => {
  const github = fakeGitHub(t);
  const out = record(github, shardsFolder(t, [passed, broken]), 1);
  assert.match(out, /No browser test passed only on its retry/);
  assert.deepEqual(github.calls(), []);
});

test('record: no step turns the run red, and a step that fails leaves the next one running', t => {
  const github = fakeGitHub(t);
  const out = record(github, shardsFolder(t), 1, { FAKE_GH_FAIL: '.' });
  assert.match(out, /::warning::could not write to the flaky test ledger/);
  assert.match(out, /::warning::could not read the flaky issues/);
  const ledgerDown = fakeGitHub(t, { issues: [ledgerWith(1, 0.5)] });
  const half = record(ledgerDown, shardsFolder(t), 1, { FAKE_GH_FAIL: '^api repos/o/r/issues/40/comments' });
  assert.match(half, /::warning::could not write to the flaky test ledger/);
  assert.equal(testIssues(ledgerDown).length, 1, 'the run\'s own recording still counts toward the issue: 3 within 7 days');
  const missing = spawnSync(process.execPath, [resolve('scripts/flaky-record.mjs'), 'record', '/nowhere', 'a', 'u'], { encoding: 'utf8', env: { ...process.env, ...github.env } });
  assert.equal(missing.status, 0);
});

test('record: this run\'s recordings are keyed by run and test, so a step run again writes each once', () => {
  const [found] = flakyTests([{ shard: '3', report: report(flaky) }]);
  const once = ledgerEntries([found], { sha: 'a', runUrl: 'u/1', at: 5 });
  assert.equal(uniqueEntries([...once, ...ledgerEntries([found], { sha: 'a', runUrl: 'u/1', at: 9 })]).length, 1);
  assert.equal(uniqueEntries([...once, ...ledgerEntries([found], { sha: 'a', runUrl: 'u/2', at: 9 })]).length, 2);
});

// ---- the workflows ----

test('a fix\'s close stays closed: no watch reopens it, and no workflow on a close reopens a flaky issue (#2902)', () => {
  assert.equal(existsSync('.github/workflows/flaky-watch.yml'), false, 'the 7-day watch is gone');
  for (const name of readdirSync('.github/workflows')) {
    const text = readFileSync(join('.github/workflows', name), 'utf8');
    const workflow = load(text);
    const types = workflow?.on?.issues?.types ?? [];
    if (!types.includes('closed')) continue;
    if (!text.includes('flaky')) continue;
    assert.equal(name, 'flaky-shape.yml', `${name} acts on a closed flaky issue`);
    assert.doesNotMatch(text, /state=open|state_reason=reopened/, 'the shape count stamps and counts; it never reopens');
  }
});

test('the job runs the recorder on main and in the merge queue, after the browser suite, the smoke set and chat-open, and never turns a run red', () => {
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const job = ci.jobs['flaky-record'];
  assert.deepEqual(job.needs, ['integration', 'smoke', 'chat-open']);
  assert.match(job.if, /needs\.chat-open\.result == 'failure'/);
  assert.equal(job['continue-on-error'], true);
  assert.deepEqual(job.permissions, { contents: 'read', issues: 'write' });
  const step = job.steps.find(item => /node scripts\/flaky-record\.mjs record /.test(item.run ?? ''));
  assert.ok(step, 'one step runs the recorder');
  assert.equal(step['continue-on-error'], true);
  assert.doesNotMatch(JSON.stringify(ci), /needs-triage|--stale/, 'nothing opens an issue in needs-triage, and the sweep is gone');
});
