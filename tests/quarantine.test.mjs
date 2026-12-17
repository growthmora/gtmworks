import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { listedSpecs } from './playwright-list.mjs';
import { closedIssues } from '../scripts/flaky-repeat.mjs';
import { caseDecisions, readRows } from '../scripts/testing-doc.mjs';
import { FILE, LIMIT, grepInvert, isProtected, parseList, queueGrepInvert } from '../scripts/quarantine-list.mjs';
import { ledgerComments } from '../scripts/flaky-ledger.mjs';
import { retryMarker } from '../scripts/flaky-record.mjs';
import { closureProblems, dueTests, showsRetry, entryProblems, failedTests, formatList, pullRequestOf, quarantinePullRequest, rowProtectedNames, staleEntries, summary } from '../scripts/quarantine.mjs';

// #2747: a flaky test that fails the merge queue for 2 pull requests is skipped in the queue's run until its fix merges.
const script = resolve('scripts/quarantine.mjs');
const entry = (n, more = {}) => ({ test: `board.spec.ts › card ${n}`, issue: 100 + n, since: '2026-12-11', ...more });
const now = Date.parse('2026-12-11T12:00:00Z');
const hoursAgo = hours => new Date(now - hours * 3600e3).toISOString();
/** A comment the recorder made on a test's issue, as `gh --jq` gives it to the quarantine: its body, when it was made and
 * who wrote it (#2960). */
const recorderComment = ({ title = 'Flaky browser test: board.spec.ts › card 1', at = new Date().toISOString(), login = 'github-actions[bot]', run = 1 } = {}) =>
  JSON.stringify({ body: `Passed only on its retry at abc ([run](https://github.com/o/r/actions/runs/${run})):\n\n- shard 2: \`Error: boom\`\n\n${retryMarker(title)}`, created_at: at, login });

test('the list round-trips through the text the file keeps, one entry a line', () => {
  const entries = [entry(1), entry(2)];
  assert.equal(formatList([]), '[]\n');
  assert.equal(formatList(entries).split('\n').length, 5, 'a line for each entry and the two brackets');
  assert.deepEqual(parseList(formatList(entries)), entries);
  assert.deepEqual(parseList(''), []);
  assert.throws(() => parseList('{}'), /must hold a list/);
});

test('a list is wrong with more than 10 entries, an entry that names no test, issue or date, a future date, or a test twice', () => {
  const today = '2026-12-11';
  assert.deepEqual(entryProblems(Array.from({ length: LIMIT }, (_, n) => entry(n)), { today }), []);
  assert.deepEqual(entryProblems(Array.from({ length: LIMIT + 1 }, (_, n) => entry(n)), { today }), [`${LIMIT + 1} entries: the list holds ${LIMIT} at most`]);
  assert.deepEqual(entryProblems([entry(1, { test: 'the board flickers' })], { today }), ['the board flickers: not written as "<spec file> › <title>"']);
  assert.deepEqual(entryProblems([entry(1, { test: 'board.spec.ts' })], { today }), ['board.spec.ts: not written as "<spec file> › <title>"']);
  assert.deepEqual(entryProblems([entry(1, { issue: '#101' })], { today }), ['board.spec.ts › card 1: names no issue']);
  assert.deepEqual(entryProblems([entry(1, { since: 'soon' })], { today }), ['board.spec.ts › card 1: no ISO date it was added']);
  assert.deepEqual(entryProblems([entry(1, { since: '2027-01-01' })], { today }), ['board.spec.ts › card 1: added on 2027-01-01, a date still to come']);
  assert.deepEqual(entryProblems([entry(1), entry(1)], { today }), ['board.spec.ts › card 1: listed twice']);
});

test('a sign-in or Company isolation test is never quarantined, by a list or by the watcher (#2760)', () => {
  assert.equal(isProtected('company-sign-in.spec.ts › any case'), true);
  assert.equal(isProtected('channels-isolation.spec.ts › a Member sees no channel'), true);
  assert.equal(isProtected('board.spec.ts › card 1'), false);
  assert.deepEqual(entryProblems([entry(1, { test: 'company-sign-in.spec.ts › any case' })], { today: '2026-12-11' }), ['company-sign-in.spec.ts › any case: a sign-in or Company isolation test is never quarantined']);
  const failed = ['company-sign-in.spec.ts › any case'];
  const found = dueTests({ runs: [run(1, 11, failed), run(2, 12, failed)], entries: [], issues: [{ number: 5, title: `Flaky browser test: ${failed[0]}`, body: '', updated_at: hoursAgo(1) }], now, retried: () => true });
  assert.deepEqual(found, { due: [], unfiled: [], protectedTests: [{ test: failed[0], prs: [11, 12] }] });
});

test('a case protected only by its row is never quarantined by the watcher either (#2763)', () => {
  const rows = [
    { file: 'failed-reads.spec.ts', title: 'a person who is not a Member still gets not found', decision: 'stays', why: 'Company isolation through the server (#777)' },
    { file: 'board.spec.ts', title: 'card 1', decision: 'stays', why: 'The board itself.' },
    { file: 'failed-reads.spec.ts', title: 'a Channel reads', decision: 'removed', why: 'Company isolation, gone with Channels.' },
  ];
  const names = rowProtectedNames(rows);
  assert.deepEqual([...names], ['failed-reads.spec.ts › a person who is not a Member still gets not found']);
  const failed = [...names];
  const found = dueTests({ runs: [run(1, 11, failed), run(2, 12, failed)], entries: [], issues: [{ number: 5, title: `Flaky browser test: ${failed[0]}`, body: '', updated_at: hoursAgo(1) }], now, protectedNames: names, retried: () => true });
  assert.deepEqual(found, { due: [], unfiled: [], protectedTests: [{ test: failed[0], prs: [11, 12] }] });
  assert.equal(dueTests({ runs: [run(1, 11, failed), run(2, 12, failed)], entries: [], issues: [{ number: 5, title: `Flaky browser test: ${failed[0]}`, body: '', updated_at: hoursAgo(1) }], now, retried: () => true }).due.length, 1, 'with no rows read, the file name is all there is');
});

test('an entry is stale after 7 whole days, and not before', () => {
  assert.deepEqual(staleEntries([entry(1, { since: '2026-12-04' }), entry(2, { since: '2026-12-03' }), entry(3)], now).map(item => item.issue), [102]);
});

test('the queue leaves out a listed test by its file and title, and no other test', () => {
  const [pattern] = grepInvert([{ test: 'board.spec.ts › archive › a card (#1) is archived [x]', issue: 1, since: '2026-12-11' }]);
  // Playwright's grep text: the project, the file, every describe title and the title, joined by spaces.
  assert.equal(pattern.test(' functional board.spec.ts archive a card (#1) is archived [x]'), true);
  assert.equal(pattern.test(' functional board.spec.ts archive a card (#1) is archived [x] in Arabic'), false, 'a longer title is another test');
  assert.equal(pattern.test(' functional other.spec.ts archive a card (#1) is archived [x]'), false, 'another file with the same title is another test');
  assert.equal(pattern.test(' functional xboard.spec.ts archive a card (#1) is archived [x]'), false);
  assert.equal(pattern.test(' functional board.spec.ts archive another a card (#1) is archived [x]'), false);
  const [plain] = grepInvert([entry(1)]);
  assert.equal(plain.test(' functional board.spec.ts card 1'), true);
  assert.equal(plain.test(' functional board.spec.ts card 10'), false);
  assert.equal(plain.test(' functional board.spec.ts archive card 1'), false, 'the same title under a describe is another test (#2760)');
  // A title that holds the separator itself keeps it in Playwright's text (#2774).
  const [literal] = grepInvert([{ test: 'agent.spec.ts › Settings › Routines › shows its list', issue: 1, since: '2026-12-11' }]);
  assert.equal(literal.test(' functional agent.spec.ts Settings › Routines shows its list'), true);
  assert.equal(literal.test(' functional agent.spec.ts Settings Routines shows its list'), true);
  assert.equal(literal.test(' functional agent.spec.ts Settings › Other shows its list'), false);
  const [nested] = grepInvert([entry(1, { test: 'board.spec.ts › archive › card 1' })]);
  assert.equal(nested.test(' functional board.spec.ts archive card 1'), true);
  assert.equal(nested.test(' functional board.spec.ts card 1'), false);
});

test('only a group of the merge queue skips the list: any other run reads none', () => {
  const read = () => formatList([entry(1)]);
  assert.equal(queueGrepInvert({ GTMWORKS_QUARANTINE: 'false' }, read), undefined);
  assert.equal(queueGrepInvert({}, read), undefined);
  assert.equal(queueGrepInvert({ GTMWORKS_QUARANTINE: 'true' }, () => '[]'), undefined, 'an empty list leaves Playwright\'s own setting');
  assert.equal(queueGrepInvert({ GTMWORKS_QUARANTINE: 'true' }, read).length, 1);
});

test('the tests a shard report says failed after their retry are named as flaky-record names a test', () => {
  const run = status => ({ status });
  const report = { suites: [{ title: 'board.spec.ts', file: 'board.spec.ts', specs: [{ title: 'fails', tests: [run('unexpected')] }, { title: 'passes', tests: [run('expected')] }, { title: 'retried', tests: [run('flaky')] }], suites: [{ title: 'archive', file: 'board.spec.ts', specs: [{ title: 'a card fails', tests: [run('unexpected'), run('unexpected')] }] }] }] };
  assert.deepEqual(failedTests(report), ['board.spec.ts › fails', 'board.spec.ts › archive › a card fails']);
  assert.deepEqual(failedTests({}), []);
});

test('a group is for the pull request its branch names', () => {
  assert.equal(pullRequestOf('gh-readonly-queue/main/pr-2740-0123456789abcdef0123456789abcdef01234567'), 2740);
  assert.equal(pullRequestOf('claude/some-branch'), undefined);
  assert.equal(pullRequestOf(undefined), undefined);
});

const issues = [{ number: 500, title: 'Flaky browser test: board.spec.ts › card 1', body: '', updated_at: hoursAgo(1) }];
const run = (id, pr, failed, hours = 1) => ({ id, pr, failed, createdAt: hoursAgo(hours) });

test('a test that failed the groups of 2 different pull requests inside 4 hours is due, with its open flaky issue', () => {
  const { due, unfiled } = dueTests({ runs: [run(1, 11, ['board.spec.ts › card 1']), run(2, 12, ['board.spec.ts › card 1', 'a.spec.ts › other'])], entries: [], issues, now, retried: () => true });
  assert.deepEqual(due, [{ test: 'board.spec.ts › card 1', issue: 500, prs: [11, 12], recordings: [] }]);
  assert.deepEqual(unfiled, []);
});

test('2 failed groups of one pull request, a failure older than 4 hours, one failure, and a test already listed are not due', () => {
  const failed = ['board.spec.ts › card 1'];
  assert.deepEqual(dueTests({ runs: [run(1, 11, failed), run(2, 11, failed)], entries: [], issues, now, retried: () => true }).due, []);
  assert.deepEqual(dueTests({ runs: [run(1, 11, failed), run(2, 12, failed, 4.5)], entries: [], issues, now, retried: () => true }).due, []);
  assert.deepEqual(dueTests({ runs: [run(1, 11, failed)], entries: [], issues, now, retried: () => true }).due, []);
  assert.deepEqual(dueTests({ runs: [run(1, 11, failed), run(2, 12, failed)], entries: [{ test: failed[0], issue: 500, since: '2026-12-11' }], issues, now, retried: () => true }).due, []);
  assert.deepEqual(dueTests({ runs: [run(1, undefined, failed), run(2, 12, failed)], entries: [], issues, now, retried: () => true }).due, [], 'a group with no pull request branch counts for none');
});

test('a test with no open flaky issue is reported and not quarantined, and a merged-in issue is found through its list', () => {
  const failed = ['board.spec.ts › card 9'];
  const runs = [run(1, 11, failed), run(2, 12, failed)];
  assert.deepEqual(dueTests({ runs, entries: [], issues, now, retried: () => true }), { due: [], unfiled: [{ test: failed[0], prs: [11, 12] }], protectedTests: [] });
  const merged = [{ number: 7, title: 'Flaky browser test: board.spec.ts › card 1', body: '## Also records\n- Flaky browser test: board.spec.ts › card 9 (#9)', updated_at: hoursAgo(1) }];
  assert.deepEqual(dueTests({ runs, entries: [], issues: merged, now, retried: () => true }).due, [{ test: failed[0], issue: 7, prs: [11, 12], recordings: [] }]);
});

// #2902: a test's first recordings are in the ledger, not in an open issue, so the quarantine reads the ledger too.
test('a test the ledger shows passed on a retry within 14 days is due with no open issue: its closed issue, or none to open', () => {
  const failed = ['board.spec.ts › card 9'];
  const runs = [run(1, 11, failed), run(2, 12, failed)];
  const title = 'Flaky browser test: board.spec.ts › card 9';
  const recorded = daysAgo => ({ key: `k${daysAgo}`, title, at: now - daysAgo * 24 * 3600e3, sha: 's', run: 'r', shards: [] });
  const none = dueTests({ runs, entries: [], issues, ledger: [recorded(13)], now });
  assert.deepEqual(none.due, [{ test: failed[0], issue: undefined, prs: [11, 12], recordings: [recorded(13)] }]);
  assert.deepEqual(none.unfiled, []);
  const closed = [{ number: 8, title, body: '', state: 'closed', state_reason: 'completed' }];
  assert.deepEqual(dueTests({ runs, entries: [], issues: closed, ledger: [recorded(2)], now }).due.map(item => item.issue), [8]);
  assert.deepEqual(dueTests({ runs, entries: [], issues: closed, ledger: [recorded(15)], now }).unfiled, [{ test: failed[0], prs: [11, 12] }], 'a closed issue and a recording older than 14 days show nothing');
  assert.deepEqual(dueTests({ runs, entries: [], issues: [], ledger: [{ ...recorded(1), title: 'Flaky browser test: another' }], now }).due, []);
  // #2960: an open issue counts only by the recorder's own comment within 14 days, never by any update.
  const touched = [{ number: 9, title, body: '', state: 'open', updated_at: hoursAgo(1) }];
  const asked = [];
  assert.deepEqual(dueTests({ runs, entries: [], issues: touched, now, retried: number => { asked.push(number); return false; } }).unfiled, [{ test: failed[0], prs: [11, 12] }], 'a person\'s recent comment on an open issue shows no retry');
  assert.deepEqual(asked, [9], 'the open issue\'s comments are read');
  assert.deepEqual(dueTests({ runs, entries: [], issues: touched, now, retried: (number, about) => number === 9 && about === title }).due.map(item => item.issue), [9], 'a recorder comment about this test within 14 days does');
  assert.deepEqual(dueTests({ runs, entries: [], issues: touched, now, retried: (number, about) => about !== title }).due, [], 'one about another test the issue records does not');
  assert.deepEqual(dueTests({ runs, entries: [], issues: touched, ledger: [recorded(2)], now, retried: () => { throw new Error('the ledger is enough: no read'); } }).due.map(item => item.issue), [9]);
  assert.deepEqual(dueTests({ runs, entries: [], issues: closed, now, retried: () => true }).unfiled.length, 1, 'a closed issue\'s comments are not read');
});

test('a comment shows a retry only when the workflows\' bot made it within 14 days about this very test (#2960)', () => {
  const title = 'Flaky browser test: board.spec.ts › card 1';
  const since = now - 14 * 24 * 3600e3;
  const read = more => JSON.parse(recorderComment({ at: hoursAgo(2), ...more }));
  assert.equal(showsRetry(read(), title, since), true);
  assert.equal(showsRetry(read({ login: 'someone' }), title, since), false, 'a person\'s copy of the recorder\'s words');
  assert.equal(showsRetry(read({ at: hoursAgo(20 * 24) }), title, since), false, 'a comment made 20 days ago and edited lately, which the since read still returns');
  assert.equal(showsRetry(read({ title: 'Flaky browser test: board.spec.ts › card 2' }), title, since), false, 'a retry of another test the issue records');
  assert.equal(showsRetry({ ...read(), body: 'Passed only on its retry at abc ([run](https://github.com/o/r/actions/runs/1)):' }, title, since), false, 'an older comment with no marker names no test');
  assert.equal(showsRetry({ ...read(), body: `I saw it. ${read().body}` }, title, since), false, 'the recorder\'s words must open the comment');
});

test('a pull request leaves a test on the list only by closing its issue, and closes it only by removing the entry', () => {
  const before = [entry(1), entry(2)];
  assert.deepEqual(closureProblems({ before, after: before, closed: [] }), [], 'a pull request that touches neither');
  assert.deepEqual(closureProblems({ before, after: [entry(2)], closed: [101] }), [], 'the fix: the issue closed and the entry removed');
  assert.deepEqual(closureProblems({ before, after: before, closed: [101] }), [`board.spec.ts › card 1: this pull request closes #101 and leaves the test in ${FILE}; the fix removes its entry in the same change`]);
  assert.deepEqual(closureProblems({ before, after: [entry(2)], closed: [] }), [`board.spec.ts › card 1: its entry is removed from ${FILE} and this pull request does not close #101; an entry leaves only with the fix that closes its issue`]);
  assert.deepEqual(closureProblems({ before, after: [entry(2)], closed: [102] }).length, 2, 'closing another listed test\'s issue is not the way out');
  assert.deepEqual(closureProblems({ before: [], after: [entry(1)], closed: [101] }).length, 1, 'a pull request that adds an entry and closes its issue');
  // #2760: an entry moved to another issue is no way out of the one that was closed.
  assert.deepEqual(closureProblems({ before, after: [entry(1, { issue: 999 }), entry(2)], closed: [101] }), [`board.spec.ts › card 1: this pull request closes #101 and leaves the test in ${FILE} under another issue; the fix removes its entry in the same change`]);
  assert.deepEqual(closureProblems({ before, after: [entry(1, { issue: 999 }), entry(2)], closed: [] }), [], 'a swap with no issue closed changes nothing here');
});

test('the summary lists each skipped test with its issue, or says none is skipped', () => {
  assert.match(summary([]), /No test is skipped/);
  const text = summary([entry(1), entry(2, { test: 'a.spec.ts › a | b' })]);
  assert.match(text, /2 tests are skipped/);
  assert.match(text, /\| board\.spec\.ts › card 1 \| #101 \| 2026-12-11 \|/);
  assert.match(text, /a\.spec\.ts › a \\\| b/, 'a pipe in a title does not break the table');
});

test('the pull request that quarantines a test says which groups it failed and never closes the issue', () => {
  const added = [{ test: 'board.spec.ts › card 1', issue: 500, prs: [11, 12] }];
  const { branch, title, body } = quarantinePullRequest(added, '2026-12-11');
  assert.match(branch, /^quarantine\/2026-12-11-500-[0-9a-f]{7}$/);
  const other = quarantinePullRequest([{ test: 'board.spec.ts › card 9', issue: 500, prs: [11, 12] }], '2026-12-11').branch;
  assert.notEqual(other, branch, 'two tests of one issue are two branches (#2772)');
  assert.match(title, /^ci\(quarantine\): /);
  assert.match(body, /Quarantines #500/);
  assert.match(body, /#11, #12/);
  assert.deepEqual(closedIssues(body), [], 'merging it must leave the issue open');
  assert.match(quarantinePullRequest([...added, { test: 'a.spec.ts › b', issue: 501, prs: [1, 2] }], '2026-12-11').title, /2 flaky tests/);
});

// The committed list itself: wrong shape, too many entries, or an entry that names no test turns every pull request red.
test('the committed list is well formed, within its limit, and every entry names a browser test', () => {
  const entries = parseList(readFileSync(FILE, 'utf8'));
  const problems = entryProblems(entries, { today: new Date().toISOString().slice(0, 10) });
  if (entries.length > 0) {
    const listed = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    assert.equal(listed.status, 0, listed.stderr);
    const names = new Set(listedSpecs(JSON.parse(listed.stdout)).map(({ name }) => name));
    for (const item of entries) if (!names.has(item.test)) problems.push(`${item.test}: no browser test has this name`);
    // A case whose "stays" row names sign-in or Company isolation is never set aside, so it is never quarantined (#2760).
    const sensitive = rowProtectedNames(caseDecisions(readRows()));
    for (const item of entries) if (sensitive.has(item.test)) problems.push(`${item.test}: a sign-in or Company isolation test is never quarantined`);
  }
  assert.deepEqual(problems, []);
});

test('Playwright leaves out a listed test when the queue asks and lists it for every other run', () => {
  const [first] = listedSpecs(JSON.parse(execFileSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json', 'activity-log.spec.ts'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })));
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-quarantine-config-'));
  try {
    // The real config with another list: the config reads `tests/quarantine.json` of the folder it is run from, so the list
    // is written beside a copy of its import and only the environment differs between the two runs.
    const list = name => spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json', 'activity-log.spec.ts'], {
      encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GTMWORKS_QUARANTINE: name, GTMWORKS_QUARANTINE_FILE: join(folder, 'list.json') },
    });
    writeFileSync(join(folder, 'list.json'), formatList([{ test: first.name, issue: 1, since: '2026-12-11' }]));
    const names = result => listedSpecs(JSON.parse(result.stdout)).map(({ name }) => name);
    assert.ok(names(list('true')).length > 0 && !names(list('true')).includes(first.name), 'a group of the queue does not run it');
    assert.ok(names(list('false')).includes(first.name), 'a pull request\'s own run, and main\'s, run it');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

// The commands, with a stand-in `gh` that answers from files and records every call, and a local git remote.
function machine(t, { gh }) {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-quarantine-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git(folder, 'init', '--bare', '-b', 'main', 'origin.git');
  const work = join(folder, 'work');
  execFileSync('git', ['clone', join(folder, 'origin.git'), work], { stdio: 'ignore' });
  git(work, 'switch', '-c', 'main');
  // The checkout's own case rows, which the watcher reads for the cases they protect.
  mkdirSync(join(work, 'tests', 'rows'), { recursive: true });
  writeFileSync(join(work, FILE), '[]\n');
  git(work, 'add', '.');
  git(work, 'commit', '-m', 'start');
  git(work, 'push', 'origin', 'main');
  mkdirSync(join(folder, 'bin'));
  writeFileSync(join(folder, 'bin', 'gh'), `#!/usr/bin/env bash\nprintf '%s\\n' "$(jq -cn '$ARGS.positional' --args -- "$@")" >> "$CALLS"\n${gh}\n`);
  chmodSync(join(folder, 'bin', 'gh'), 0o755);
  const exec = (command, env = {}) => spawnSync(process.execPath, [script, command], {
    cwd: work, encoding: 'utf8', env: { ...process.env, PATH: `${join(folder, 'bin')}:${process.env.PATH}`, CALLS: join(folder, 'calls.jsonl'), REPO: 'o/r', ...env },
  });
  const calls = () => { try { return readFileSync(join(folder, 'calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line)); } catch { return []; } };
  return { folder, work, git, exec, calls };
}

const shardZip = (folder, name, failing) => {
  const report = { suites: [{ title: 'board.spec.ts', file: 'board.spec.ts', specs: failing.map(title => ({ title, tests: [{ status: 'unexpected' }] })) }] };
  mkdirSync(join(folder, name));
  writeFileSync(join(folder, name, 'times.json'), JSON.stringify(report));
  execFileSync('zip', ['-q', '-j', join(folder, `${name}.zip`), join(folder, name, 'times.json')]);
};

test('watch: 2 failed groups of different pull requests open one pull request that adds the test and arms auto-merge', t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"issues"*"labels=flaky"*|*"-f labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","updated_at":"${new Date().toISOString()}"}' ;;
  *"repos/o/r/issues/500"*) echo '{"state":"open","labels":["flaky","needs-triage"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
  *"repos/o/r/pulls"*) echo '{"number":900}' ;;
esac`;
  const { folder, work, git, exec, calls } = machine(t, { gh });
  shardZip(folder, 'shard', ['card 1']);
  const result = exec('watch', { ZIP: join(folder, 'shard.zip') });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(join(work, FILE), 'utf8').includes('"issue": 500'), true);
  const branch = git(work, 'branch', '--show-current').trim();
  assert.match(branch, /^quarantine\/\d{4}-\d{2}-\d{2}-500-[0-9a-f]{7}$/);
  assert.match(git(join(folder, 'origin.git'), 'branch', '--list', 'quarantine/*'), /quarantine\//, 'the branch is pushed');
  const made = calls().map(call => call.join(' '));
  assert.ok(made.some(call => /^api repos\/o\/r\/pulls .*head=quarantine\/.* base=main/.test(call)), made.join('\n'));
  assert.ok(made.some(call => call.startsWith('workflow run ci.yml --ref quarantine/')), 'asks for `check` on the branch');
  assert.ok(made.some(call => call === 'pr merge 900 --auto --squash -R o/r'), 'arms auto-merge');
  assert.equal(made.filter(call => /--method PATCH.*issues\/500/.test(call)).length, 1, 'the issue is set to priority:p0 and ready-for-agent, never closed (#2767)');
  assert.ok(!made.some(call => /issues\/500.*state=closed/.test(call)));
});

test('watch: a comment read that fails for one test leaves the other due test handled (#2989\'s review)', t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) echo 'HTTP 502' >&2; exit 1 ;;
  *"issues/501/comments"*) printf '%s\\n' '${recorderComment({ title: 'Flaky browser test: board.spec.ts › card 2' })}' ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"issues"*"labels=flaky"*|*"-f labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","state":"open"}' '{"number":501,"title":"Flaky browser test: board.spec.ts › card 2","body":"","state":"open"}' ;;
  *"--method PATCH"*) echo '{}' ;;
  *"repos/o/r/issues/50"[01]*) echo '{"state":"open","body":"","labels":["flaky","needs-triage"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
  *"repos/o/r/pulls"*) echo '{"number":900}' ;;
esac`;
  const { folder, work, exec, calls } = machine(t, { gh });
  shardZip(folder, 'shard', ['card 1', 'card 2']);
  const result = exec('watch', { ZIP: join(folder, 'shard.zip') });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /::warning::#500: its comments could not be read, so they show no retry of Flaky browser test: board\.spec\.ts › card 1/);
  assert.match(result.stdout, /board\.spec\.ts › card 1 failed the groups of .*it stays in the queue's run/);
  assert.deepEqual(JSON.parse(readFileSync(join(work, FILE), 'utf8')).map(item => [item.test, item.issue]), [['board.spec.ts › card 2', 501]], 'the other test is still quarantined');
  const made = calls().map(call => call.join(' '));
  assert.ok(made.some(call => /--method PATCH.*issues\/501/.test(call)), 'and its issue held');
  assert.ok(!made.some(call => /--method PATCH.*issues\/500/.test(call)));
});

// A step that fails around the push (#2772): the issue's labels come first and leave nothing behind; a branch pushed with no
// pull request is the workflow's own and is written again by the next run.
const failingMachine = t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"issues"*"labels=flaky"*|*"-f labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","updated_at":"${new Date().toISOString()}"}' ;;
  *"--method PATCH"*) [ -n "$FAIL_LABEL" ] && { echo refused >&2; exit 1; }; echo '{}' ;;
  *"repos/o/r/issues/500"*) echo '{"state":"open","labels":["flaky","needs-triage"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
  *"repos/o/r/pulls"*) [ -n "$FAIL_PULL" ] && { echo refused >&2; exit 1; }; echo '{"number":900}' ;;
esac`;
  const made = machine(t, { gh });
  shardZip(made.folder, 'shard', ['card 1']);
  const remote = () => made.git(join(made.folder, 'origin.git'), 'branch', '--list', 'quarantine/*').trim();
  return { ...made, remote, run: env => made.exec('watch', { ZIP: join(made.folder, 'shard.zip'), ...env }) };
};

test('watch: an open proposal that lacks its check is finished even when nothing is due (#2781)', t => {
  const { calls, result } = waitingMachine(t, { run: 0, autoMerge: 'null', failing: [] });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const made = calls().map(call => call.join(' '));
  assert.ok(made.includes('workflow run ci.yml --ref quarantine/2026-12-11-500 -R o/r'), made.join('\n'));
  assert.ok(made.includes('pr merge 901 --auto --squash -R o/r'), made.join('\n'));
});

test('watch: a new proposal is built from main as it is, not from the list read before a proposal merged (#2781)', t => {
  const { folder, work, git, run } = failingMachine(t);
  // Another proposal merged after this run's checkout: a second clone adds an entry to main.
  const other = join(folder, 'other');
  execFileSync('git', ['clone', join(folder, 'origin.git'), other], { stdio: 'ignore' });
  writeFileSync(join(other, FILE), formatList([{ test: 'other.spec.ts › a test', issue: 600, since: '2026-12-10' }]));
  git(other, 'add', '.');
  git(other, 'commit', '-m', 'another proposal merged');
  git(other, 'push', 'origin', 'HEAD:main');
  const result = run({});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const list = JSON.parse(readFileSync(join(work, FILE), 'utf8'));
  assert.deepEqual(list.map(entry => entry.issue).sort(), [500, 600], 'the new entry is added to the merged list, so the two do not conflict');
});

test('watch: an issue that cannot be labelled leaves no branch behind (#2772)', t => {
  const { remote, run } = failingMachine(t);
  const result = run({ FAIL_LABEL: '1' });
  assert.notEqual(result.status, 0);
  assert.equal(remote(), '', 'nothing was pushed');
});

test('watch: a branch pushed with no pull request is written again by the next run, not refused (#2772)', t => {
  const { work, git, remote, run, calls } = failingMachine(t);
  const first = run({ FAIL_PULL: '1', GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' });
  assert.notEqual(first.status, 0);
  assert.match(remote(), /quarantine\//, 'the branch was pushed before the pull request failed');
  // The next run is a fresh checkout of main, whose commit does not descend from the first.
  git(work, 'switch', 'main');
  git(work, 'branch', '-D', git(work, 'branch', '--list', 'quarantine/*').trim());
  const second = run({ GIT_AUTHOR_DATE: '2021-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2021-01-01T00:00:00Z' });
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.ok(calls().some(call => call.join(' ') === 'pr merge 900 --auto --squash -R o/r'), 'its pull request opens and is armed');
});

test('watch: one failed group, or a test with no flaky issue, or a full list opens nothing', t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = branches => `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' ${branches.map(([id, pr]) => `'{"id":${id},"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-${pr}-aaaa"}'`).join(' ')} ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","updated_at":"${new Date().toISOString()}"}' ;;
  *"repos/o/r/issues/500"*) echo '{"state":"open","labels":["flaky","needs-triage"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
esac`;
  const one = machine(t, { gh: gh([[1, 11]]) });
  shardZip(one.folder, 'shard', ['card 1']);
  assert.equal(one.exec('watch', { ZIP: join(one.folder, 'shard.zip') }).status, 0);
  assert.equal(one.calls().filter(call => call.includes('pr') || call[0] === 'workflow').length, 0);
  assert.equal(readFileSync(join(one.work, FILE), 'utf8'), '[]\n');

  const unfiled = machine(t, { gh: gh([[1, 11], [2, 12]]) });
  shardZip(unfiled.folder, 'shard', ['card 7']);
  const result = unfiled.exec('watch', { ZIP: join(unfiled.folder, 'shard.zip') });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /nor an open flaky issue shows it passed on a retry/);
  assert.equal(readFileSync(join(unfiled.work, FILE), 'utf8'), '[]\n');

  const full = machine(t, { gh: gh([[1, 11], [2, 12]]) });
  writeFileSync(join(full.work, FILE), formatList(Array.from({ length: LIMIT }, (_, n) => entry(n, { test: `x.spec.ts › t${n}` }))));
  shardZip(full.folder, 'shard', ['card 1']);
  const crowded = full.exec('watch', { ZIP: join(full.folder, 'shard.zip') });
  assert.equal(crowded.status, 0, crowded.stderr);
  assert.match(crowded.stdout, /the list holds 10 tests/);
  assert.ok(full.calls().some(call => call.join(' ').includes('issues/500/comments')), 'the issue is told why it stays in the queue');
  assert.equal(full.calls().filter(call => call[0] === 'workflow' || call[0] === 'pr').length, 0);
});

// An open quarantine pull request that already adds the test (#2760): one that is set up is left alone, one that a failed
// step left without its check or auto-merge is finished.
const waitingMachine = (t, { run, autoMerge, repo = 'o/r', base = 'main', names = 'board.spec.ts › card 1', failing = ['card 1'] }) => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"-f branch=quarantine/"*) echo ${run} ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","updated_at":"${new Date().toISOString()}"}' ;;
  *"repos/o/r/issues/500"*) echo '{"state":"open","labels":["flaky","needs-triage"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) echo '{"number":901,"head":{"ref":"quarantine/2026-12-11-500","repo":{"full_name":"${repo}"}},"base":{"ref":"${base}"},"auto_merge":${autoMerge},"body":"- Quarantines #500: ${names.replace(/`/g, '')} failed. <!-- quarantines:500:${encodeURIComponent(names)} -->"}' ;;
  *"repos/o/r/pulls"*) echo '{"number":900}' ;;
esac`;
  const made = machine(t, { gh });
  shardZip(made.folder, 'shard', failing);
  return { ...made, result: made.exec('watch', { ZIP: join(made.folder, 'shard.zip') }) };
};

test('watch: a test an open quarantine pull request already adds is left to it, and nothing is opened again', t => {
  const { work, calls, result } = waitingMachine(t, { run: 1, autoMerge: '{"merge_method":"SQUASH"}' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /already adds/);
  assert.equal(calls().filter(call => call[0] === 'workflow' || call[0] === 'pr').length, 0);
  assert.equal(readFileSync(join(work, FILE), 'utf8'), '[]\n');
});

test('watch: a pull request for another test of the same issue is not taken for the one that is due, and waits for it to merge (#2767, #2774)', t => {
  const { calls, result } = waitingMachine(t, { run: 1, autoMerge: '{"merge_method":"SQUASH"}', names: 'board.spec.ts › card 9' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout, /already adds/);
  assert.match(result.stdout, /is opened after it merges/);
  assert.equal(calls().filter(call => call[0] === 'workflow' || call[0] === 'pr').length, 0, 'two proposals from one list would conflict: only one is open at a time');
});

test('watch: a test whose title holds a backtick is still known to its open pull request (#2774)', t => {
  const { calls, result } = waitingMachine(t, { run: 1, autoMerge: '{"merge_method":"SQUASH"}', names: 'board.spec.ts › card 1' });
  assert.match(result.stdout, /already adds/);
  assert.equal(calls().filter(call => call[0] === 'pr').length, 0);
  // The marker, not the display line, is what is read: a backtick in a title cannot end it.
  const { body } = quarantinePullRequest([{ test: 'a.spec.ts › has a `tick` in it', issue: 7, prs: [1, 2] }], '2026-12-11');
  const [, issue, test] = body.match(/<!-- quarantines:(\d+):(\S+) -->/);
  assert.equal(`${issue} ${decodeURIComponent(test)}`, '7 a.spec.ts › has a `tick` in it');
});

test('watch: the issue of a test it quarantines is set to priority:p0 and ready-for-agent before the pull request opens (#2767)', t => {
  const { calls, run } = failingMachine(t);
  const result = run({});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const patch = calls().map(call => call.join(' ')).find(call => call.includes('--method PATCH') && call.includes('issues/500'));
  assert.ok(patch, 'the issue is patched');
  for (const label of ['priority:p0', 'ready-for-agent']) assert.ok(patch.includes(`labels[]=${label}`), patch);
  assert.ok(!patch.includes('needs-triage'), patch);
});

test('watch: a test the ledger shows passed on a retry, with no flaky issue, gets one at priority:p0 and ready-for-agent, and its entry names it (#2902)', t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) echo '{"number":40,"comments":1,"updated_at":"${new Date().toISOString()}"}' ;;
  *"repos/o/r/issues/40/comments"*) cat "$LEDGER" ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"labels=flaky"*) true ;;
  *"repos/o/r/issues -f title="*) echo 501 ;;
  *"repos/o/r/issues/501"*) echo '{"state":"open","labels":["flaky","priority:p0","ready-for-agent"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
  *"repos/o/r/pulls"*) echo '{"number":900}' ;;
esac`;
  const { folder, work, exec, calls } = machine(t, { gh });
  shardZip(folder, 'shard', ['card 1']);
  const recording = { key: 'k', title: 'Flaky browser test: board.spec.ts › card 1', where: 'board.spec.ts:4', at: Date.now() - 3 * 24 * 3600e3, sha: 'abc', run: 'https://github.com/o/r/actions/runs/5', shards: [{ shard: '2', failure: 'Error: boom' }] };
  writeFileSync(join(folder, 'ledger.jsonl'), `${JSON.stringify({ body: ledgerComments([recording])[0], login: 'github-actions[bot]' })}\n`);
  const result = exec('watch', { ZIP: join(folder, 'shard.zip'), LEDGER: join(folder, 'ledger.jsonl') });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const open = calls().find(call => call[1] === 'repos/o/r/issues' && call.some(arg => arg.startsWith('title=')));
  assert.ok(open, 'an issue is opened');
  assert.ok(open.includes('title=Flaky browser test: board.spec.ts › card 1'));
  assert.deepEqual(open.filter(arg => arg.startsWith('labels[]=')), ['labels[]=flaky', 'labels[]=priority:p0', 'labels[]=ready-for-agent']);
  assert.match(open.find(arg => arg.startsWith('body=')), /actions\/runs\/5\)/, 'naming the ledger\'s recording');
  assert.match(open.find(arg => arg.startsWith('body=')), /pull requests #11, #12/);
  assert.equal(JSON.parse(readFileSync(join(work, FILE), 'utf8'))[0].issue, 501, 'the entry names the issue it opened');
  assert.ok(calls().some(call => call.join(' ') === 'pr merge 900 --auto --squash -R o/r'));
});

test('watch: an open issue with only a person\'s comment within 14 days stays in the queue, and a hold takes the move\'s marker out (#2960)', t => {
  const created = new Date(Date.now() - 3600e3).toISOString();
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) if [ "$COMMENT" = refused ]; then echo 'HTTP 502' >&2; exit 1; fi; printf '%s\\n' "$COMMENT" ;;
  *"actions/workflows/ci.yml/runs"*) printf '%s\\n' '{"id":1,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-11-aaaa"}' '{"id":2,"createdAt":"${created}","branch":"gh-readonly-queue/main/pr-12-bbbb"}' ;;
  *"actions/runs/"*"/artifacts"*) echo 7 ;;
  *"actions/artifacts/7/zip"*) cat "$ZIP" ;;
  *"labels=flaky"*) printf '%s\\n' '{"number":500,"title":"Flaky browser test: board.spec.ts › card 1","body":"","state":"open"}' ;;
  *"--method PATCH"*) echo '{}' ;;
  *"repos/o/r/issues/500"*) echo '{"state":"closed","body":"first\\n\\n<!-- flaky-ledger-moved: 2026-12-12T09:00:00.000Z -->\\n","labels":["flaky"]}' ;;
  *"repos/o/r/pulls"*"state=open"*) true ;;
  *"repos/o/r/pulls"*) echo '{"number":900}' ;;
esac`;
  const person = machine(t, { gh });
  shardZip(person.folder, 'shard', ['card 1']);
  const quiet = person.exec('watch', { ZIP: join(person.folder, 'shard.zip'), COMMENT: '{"body":"I looked at this and it seems fine."}' });
  assert.equal(quiet.status, 0, quiet.stdout + quiet.stderr);
  assert.match(quiet.stdout, /nor an open flaky issue shows it passed on a retry/);
  assert.equal(person.calls().filter(call => call[0] === 'pr').length, 0);

  const forger = machine(t, { gh });
  shardZip(forger.folder, 'shard', ['card 1']);
  const forged = forger.exec('watch', { ZIP: join(forger.folder, 'shard.zip'), COMMENT: recorderComment({ run: 3, login: 'someone' }) });
  assert.equal(forged.status, 0, forged.stdout + forged.stderr);
  assert.match(forged.stdout, /nor an open flaky issue shows it passed on a retry/, 'the recorder\'s words written by a person are no run\'s');
  assert.equal(forger.calls().filter(call => call[0] === 'pr').length, 0);
  assert.ok(forger.calls().some(call => call.join(' ').includes('issues/500/comments') && call.join(' ').includes('.user.login')), 'the comments are read with their author');

  const refused = machine(t, { gh });
  shardZip(refused.folder, 'shard', ['card 1']);
  const unread = refused.exec('watch', { ZIP: join(refused.folder, 'shard.zip'), COMMENT: 'refused' });
  assert.equal(unread.status, 0, 'a comment read that fails shows no retry of that test alone, and the watch goes on');
  assert.match(unread.stdout, /::warning::#500: its comments could not be read/);
  assert.match(unread.stdout, /nor an open flaky issue shows it passed on a retry/);

  const recorded = machine(t, { gh });
  shardZip(recorded.folder, 'shard', ['card 1']);
  const held = recorded.exec('watch', { ZIP: join(recorded.folder, 'shard.zip'), COMMENT: recorderComment({ run: 3 }) });
  assert.equal(held.status, 0, held.stdout + held.stderr);
  const patch = recorded.calls().find(call => call.includes('--method') && call.includes('repos/o/r/issues/500'));
  assert.ok(patch, 'the issue is held');
  assert.equal(patch.find(arg => arg.startsWith('body=')), 'body=first\n', 'its reopen takes the marker out');
});

test('watch: a quarantine proposal beyond the first page of open pull requests is still found (#2777)', t => {
  const { result, calls } = waitingMachine(t, { run: 1, autoMerge: '{"merge_method":"SQUASH"}' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const lookup = calls().map(call => call.join(' ')).find(call => call.includes('repos/o/r/pulls') && call.includes('state=open'));
  assert.match(lookup, /--paginate .*--jq \.\[\]$/, 'every page is read');
});

test('watch: an open quarantine pull request that has no check run and no auto-merge is finished, not skipped (#2760)', t => {
  const { work, calls, result } = waitingMachine(t, { run: 0, autoMerge: 'null' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const made = calls().map(call => call.join(' '));
  assert.ok(made.includes('workflow run ci.yml --ref quarantine/2026-12-11-500 -R o/r'), made.join('\n'));
  assert.ok(made.includes('pr merge 901 --auto --squash -R o/r'), made.join('\n'));
  assert.equal(readFileSync(join(work, FILE), 'utf8'), '[]\n', 'it opens no second pull request');
});

test('watch: a pull request from another repository or into another base is none of the workflow\'s own, and is neither resumed nor armed (#2763)', t => {
  for (const other of [{ repo: 'someone/fork' }, { base: 'release' }]) {
    const { calls, result } = waitingMachine(t, { run: 0, autoMerge: 'null', ...other });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.ok(!calls().some(call => call.join(' ').includes('pr merge 901')), JSON.stringify(other));
    assert.ok(calls().some(call => call.join(' ').startsWith('pr merge 900 ')), 'the workflow opens and arms its own instead');
  }
});

test('watch: a quarantine pull request with its check run only arms auto-merge, and one already in the queue refusing it is no failure (#2760)', t => {
  const { calls, result } = waitingMachine(t, { run: 1, autoMerge: 'null' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const made = calls().map(call => call.join(' '));
  assert.equal(made.filter(call => call.startsWith('workflow')).length, 0, 'its check was asked for already');
  assert.ok(made.includes('pr merge 901 --auto --squash -R o/r'));
});

test('expire: an entry older than 7 days reopens its issue at priority:p0 and fails the run; a younger list passes', t => {
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"--method PATCH"*|*"/comments"*) echo ok ;;
  *"repos/o/r/issues/101"*) echo '{"state":"closed","labels":["flaky","needs-info","priority:p2"]}' ;;
esac`;
  const { work, exec, calls } = machine(t, { gh });
  // Dates from the command's own clock (#2760): a fixed date would turn the young entry stale one day.
  const daysAgo = days => new Date(Date.now() - days * 86400e3).toISOString().slice(0, 10);
  writeFileSync(join(work, FILE), formatList([entry(1, { since: daysAgo(40) }), entry(2, { since: daysAgo(1) })]));
  const failed = exec('expire');
  assert.equal(failed.status, 1, failed.stdout + failed.stderr);
  assert.match(failed.stdout, /::error::board\.spec\.ts › card 1 \(#101\)/);
  const made = calls().map(call => call.join(' '));
  const patch = made.find(call => call.includes('--method PATCH'));
  assert.ok(patch.includes('repos/o/r/issues/101') && patch.includes('state=open'), patch);
  for (const label of ['flaky', 'priority:p0', 'ready-for-agent']) assert.ok(patch.includes(`labels[]=${label}`), `${label}: ${patch}`);
  assert.ok(!patch.includes('needs-info') && !patch.includes('priority:p2'), patch);
  assert.equal(made.filter(call => call.includes('/comments')).length, 1);
  assert.equal(made.filter(call => call.includes('issues/102')).length, 0, 'a young entry is left');

  writeFileSync(join(work, FILE), formatList([entry(2, { since: daysAgo(1) })]));
  assert.equal(exec('expire').status, 0);
});

test('expire: an issue that is open at priority:p0 and ready-for-agent already is not commented on again', t => {
  const gh = `
case "$*" in
  *"labels=flaky-ledger"*) true ;;
  *"issues/500/comments"*) printf '%s\\n' '${recorderComment()}' ;;
  *"repos/o/r/issues/101"*) echo '{"state":"open","labels":["flaky","priority:p0","ready-for-agent"]}' ;;
esac`;
  const { work, exec, calls } = machine(t, { gh });
  writeFileSync(join(work, FILE), formatList([entry(1, { since: new Date(Date.now() - 40 * 86400e3).toISOString().slice(0, 10) })]));
  assert.equal(exec('expire').status, 1, 'the run is still red until the entry is gone');
  assert.equal(calls().filter(call => call.includes('--method') || call.join(' ').includes('/comments')).length, 0);
});

test('check-pr: runs against the base branch\'s list, as `check` runs it', t => {
  const { work, git, exec } = machine(t, { gh: '' });
  writeFileSync(join(work, FILE), formatList([entry(1)]));
  git(work, 'commit', '-am', 'quarantine card 1');
  git(work, 'push', 'origin', 'main');
  git(work, 'switch', '-c', 'fix');
  const run = body => exec('check-pr', { BASE_REF: 'main', PR_BODY: body });

  assert.equal(run('Nothing closed').status, 0, 'a pull request that touches the list in no way');
  assert.equal(run('Closes #101').status, 1, 'closes the issue and keeps the entry');
  writeFileSync(join(work, FILE), '[]\n');
  assert.equal(run('Closes #101').status, 0, 'the fix: closes the issue and removes the entry');
  assert.equal(run('Closes #77').status, 1, 'removes the entry and closes another issue');
  assert.match(run('Nothing').stdout, /::error::board\.spec\.ts › card 1: its entry is removed/);
});

test('check-pr: reads the base the checkout was tested on, so an entry main gained since is not blamed on the pull request (#2760)', t => {
  const { work, git, exec } = machine(t, { gh: '' });
  // The pull request's checkout: a merge commit of the base it was tested on (the first parent) and the head.
  git(work, 'switch', '-c', 'head');
  writeFileSync(join(work, 'other.txt'), 'a change that leaves the list alone\n');
  git(work, 'add', '.');
  git(work, 'commit', '-m', 'the change');
  git(work, 'switch', 'main');
  git(work, 'switch', '-c', 'merge-ref');
  git(work, 'merge', '--no-ff', '-m', 'merge', 'head');
  // Then main gains an entry, which the checkout does not have.
  git(work, 'switch', 'main');
  writeFileSync(join(work, FILE), formatList([entry(1)]));
  git(work, 'commit', '-am', 'quarantine card 1');
  git(work, 'push', 'origin', 'main');
  git(work, 'switch', 'merge-ref');
  const result = exec('check-pr', { BASE_REF: 'main', PR_BODY: 'Nothing closed' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the workflows: the queue\'s run skips the list, `check` holds the rule and summarises it, and the two new workflows hold the permissions they need', () => {
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const quarantineEnv = job => ci.jobs[job].steps.find(step => step.env?.GTMWORKS_QUARANTINE)?.env.GTMWORKS_QUARANTINE;
  for (const job of ['integration', 'chat-open']) assert.equal(quarantineEnv(job), "${{ github.event_name == 'merge_group' && 'true' || 'false' }}", job);
  const check = ci.jobs.check.steps;
  const rule = check.find(step => step.run === 'node scripts/quarantine.mjs check-pr');
  assert.equal(rule.if, "${{ github.event_name == 'pull_request' && steps.superseded.outputs.by == '' }}", 'skipped on a run a newer one superseded (#2867)');
  assert.deepEqual(Object.keys(rule.env).sort(), ['BASE_REF', 'PR_BODY', 'REPO']);
  assert.equal(check.find(step => step.run === 'node scripts/quarantine.mjs summary').if, "${{ github.event_name == 'merge_group' }}");

  const watch = load(readFileSync('.github/workflows/quarantine.yml', 'utf8'));
  assert.deepEqual(watch.on.workflow_run, { workflows: ['CI'], types: ['completed'] });
  assert.match(watch.jobs.watch.if, /merge_group/);
  assert.match(watch.jobs.watch.if, /conclusion == 'failure'/);
  assert.deepEqual(watch.jobs.watch.permissions, { contents: 'write', 'pull-requests': 'write', issues: 'write', actions: 'write' });
  assert.equal(watch.concurrency['cancel-in-progress'], false);
  assert.equal(watch.jobs.watch.steps.at(-1).run, 'node scripts/quarantine.mjs watch');

  const daily = load(readFileSync('.github/workflows/quarantine-daily.yml', 'utf8'));
  assert.equal(daily.on.schedule.length, 1);
  assert.deepEqual(daily.jobs.expire.permissions, { contents: 'read', issues: 'write' });
  assert.equal(daily.jobs.expire.steps.at(-1).run, 'node scripts/quarantine.mjs expire');
});

// #3665: an edit after the merge runs `check` on a depth-2 checkout whose HEAD is the base branch's tip itself, with one
// parent. The quarantine's base lookup then fetched that very commit at depth 1, which made HEAD a shallow boundary, and
// the next step, the Plan board version check, could not read HEAD^1. Both real commands run here in CI's order.
function shallowMain(t, { contract }) {
  const folder = mkdtempSync(join(tmpdir(), 'gtmworks-quarantine-shallow-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
  git(folder, 'init', '--bare', '-b', 'main', 'origin.git');
  const seed = join(folder, 'seed');
  execFileSync('git', ['clone', join(folder, 'origin.git'), seed], { stdio: 'ignore' });
  git(seed, 'switch', '-c', 'main');
  mkdirSync(join(seed, 'addons', 'plan-board'), { recursive: true });
  mkdirSync(join(seed, 'tests'));
  writeFileSync(join(seed, 'addons', 'plan-board', 'contract.mjs'), 'export const contract = 1;\n');
  writeFileSync(join(seed, 'addons', 'plan-board', 'package.json'), '{ "version": "1.0.0" }\n');
  writeFileSync(join(seed, FILE), formatList([entry(1)]));
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'one');
  git(seed, 'tag', 'plan-board-v1.0.0');
  if (contract) writeFileSync(join(seed, 'addons', 'plan-board', 'contract.mjs'), 'export const contract = 2;\n');
  else writeFileSync(join(seed, 'other.txt'), 'a squash that leaves the contract alone\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'two');
  git(seed, 'push', '--tags', 'origin', 'main');
  // CI's checkout: two commits of main, its tip checked out.
  const work = join(folder, 'work');
  execFileSync('git', ['clone', '--depth=2', `file://${join(folder, 'origin.git')}`, work], { stdio: 'ignore' });
  const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: work, encoding: 'utf8', env: { ...process.env, REPO: 'o/r', BASE_REF: 'main', ...env } });
  return { seed, work, git, quarantine: body => run([script, 'check-pr'], { PR_BODY: body }), version: () => run([resolve('scripts/check-plan-board-version.mjs')]) };
}

test('check-pr: on a checkout that is the base branch\'s tip, it leaves HEAD\'s first parent for the version check that follows (#3665)', t => {
  const { work, git, quarantine, version } = shallowMain(t, { contract: false });
  const before = version();
  assert.equal(before.status, 0, before.stdout + before.stderr);
  const checked = quarantine('Closes #3526');
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.equal(git(work, 'rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 2, 'HEAD keeps its parent');
  const after = version();
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

test('check-pr: on that same checkout each guard still refuses its own violation (#3665)', t => {
  const { quarantine, version } = shallowMain(t, { contract: true });
  const kept = quarantine('Closes #101');
  assert.equal(kept.status, 1, 'closes a quarantined test\'s issue and keeps its entry');
  assert.match(kept.stdout, /::error::board\.spec\.ts › card 1/);
  const refused = version();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /still 1\.0\.0/, 'refused for the contract, not for an unreadable HEAD^1');
});

test('check-pr: a base branch that moved past the checkout is fetched and read, and HEAD keeps its parent (#3665)', t => {
  const { seed, work, git, quarantine, version } = shallowMain(t, { contract: false });
  writeFileSync(join(seed, FILE), formatList([entry(1), entry(2)]));
  git(seed, 'commit', '-am', 'three: main quarantines card 2');
  git(seed, 'push', 'origin', 'main');
  const checked = quarantine('Nothing closed');
  assert.equal(checked.status, 1, 'the checkout lacks the entry the base tip holds');
  assert.match(checked.stdout, /::error::board\.spec\.ts › card 2/);
  assert.equal(git(work, 'rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 2, 'HEAD keeps its parent');
  const after = version();
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

test('check-pr: a pull request\'s merge checkout, with its base moved on since, reads its first parent and leaves it for the version check (#3665)', t => {
  const { seed, work, git, quarantine, version } = shallowMain(t, { contract: false });
  // A pull request's merge commit: the base it was tested on, then its head, pushed as the ref CI checks out.
  git(seed, 'switch', '-c', 'head');
  writeFileSync(join(seed, 'feature.txt'), 'the pull request\'s change\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-m', 'the change');
  git(seed, 'switch', 'main');
  git(seed, 'switch', '-c', 'merge-ref');
  git(seed, 'merge', '--no-ff', '-m', 'merge', 'head');
  git(seed, 'push', 'origin', 'merge-ref');
  // Main then quarantines another test, which the pull request's checkout does not hold.
  git(seed, 'switch', 'main');
  writeFileSync(join(seed, FILE), formatList([entry(1), entry(2)]));
  git(seed, 'commit', '-am', 'three: main quarantines card 2');
  git(seed, 'push', 'origin', 'main');
  git(work, 'fetch', '--depth=2', 'origin', 'merge-ref');
  git(work, 'checkout', '-q', '--detach', 'FETCH_HEAD');
  assert.equal(git(work, 'rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 3, 'a merge checkout');
  const checked = quarantine('Nothing closed');
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  assert.equal(git(work, 'rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ').length, 3, 'HEAD keeps both parents');
  const after = version();
  assert.equal(after.status, 0, after.stdout + after.stderr);
});
