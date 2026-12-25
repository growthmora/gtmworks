import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { judge, report, waitFor } from '../scripts/pr-edit-code-result.mjs';
import { closedIssues, issuesToRead, markOf, planRunners, repeatCounts, REPEATS, resultOnHead, RUNNER_SECONDS, runnerSeconds, splitOnHead, testOf, testsToRepeat } from '../scripts/flaky-repeat.mjs';

// A pull request that closes a `flaky` issue repeats that issue's tests 50 times with no retry before it can merge (#2545).
// This is the pure part: a pull request body and the issues it closes become the tests to repeat, each as the file and the
// exact-title `--grep` Playwright is given.
const flaky = (number, title, body = '', labels = ['flaky', 'needs-info']) => ({ number, title, body, labels });
const title = 'Flaky browser test: board.spec.ts › archive › a card is archived';

test('every closing keyword GitHub reads closes the issue after it, in any case, with a colon or a link', () => {
  for (const keyword of ['Close', 'closes', 'CLOSED', 'fix', 'Fixes', 'fixed', 'resolve', 'Resolves', 'resolved']) {
    assert.deepEqual(closedIssues(`${keyword} #12`), [12], keyword);
  }
  assert.deepEqual(closedIssues('Closes: #7'), [7]);
  assert.deepEqual(closedIssues('Fixes example/app#800', { repo: 'example/app' }), [800]);
  assert.deepEqual(closedIssues('Fixes https://github.com/example/app/issues/900', { repo: 'example/app' }), [900]);
  assert.deepEqual(closedIssues('Closes #3\nResolves #1, fixes #2 and closes #3'), [1, 2, 3]);
});

test('what GitHub does not read as a close closes nothing: a bare number, a second number, another repository, code and comments', () => {
  assert.deepEqual(closedIssues('See #5, related to #6. Prefix #7, disclose #8, closer #9, fixing #10'), []);
  assert.deepEqual(closedIssues('Closes #1, #2 and #3'), [1], 'one keyword closes the one reference after it');
  assert.deepEqual(closedIssues('Closes other/repo#400', { repo: 'example/app' }), []);
  assert.deepEqual(closedIssues('Closes https://github.com/other/repo/issues/400', { repo: 'example/app' }), []);
  assert.deepEqual(closedIssues('Use `Closes #1` in a body.\n\n```\nFixes #2\n```\n\n<!-- Resolves #3 -->\nCloses #4'), [4]);
  assert.deepEqual(closedIssues(''), []);
  assert.deepEqual(closedIssues(undefined), []);
  assert.deepEqual(closedIssues(null), []);
});

test('a test title becomes its file and an exact-title grep that ends where the title does', () => {
  assert.deepEqual(testOf(title), {
    title: 'board.spec.ts › archive › a card is archived',
    file: 'board.spec.ts',
    fileFilter: '(?:^|/)board\\.spec\\.ts$',
    grep: '(?:^|\\s)archive a card is archived$',
    cut: false,
  });
  // A test at the top of its file has no describe, and the title may hold the "(#n)" an "## Also records" line ends with.
  assert.equal(testOf('Flaky browser test: home.spec.ts › home opens (#1374)', { merged: true }).grep, '(?:^|\\s)(?:home opens \\(#1374\\)|home opens)$');
  assert.equal(testOf('home.spec.ts › home opens').grep, '(?:^|\\s)home opens$', 'the prefix is optional on a line of the list');
});

test('regex characters in a title are escaped, so the grep matches the title and nothing else', () => {
  const { grep, fileFilter } = testOf('Flaky browser test: a-b.spec.ts › a (b) [c] › costs $5 + 2 * 3? yes | no ^ {x} \\ ok');
  assert.equal(fileFilter, '(?:^|/)a-b\\.spec\\.ts$');
  const text = 'a (b) [c] costs $5 + 2 * 3? yes | no ^ {x} \\ ok';
  assert.ok(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text}`));
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text.replace('$5', '$6')}`), false);
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts ${text} later`), false, 'a longer title is another test');
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts x ${text}`), true, 'a describe above it is part of the path Playwright greps');
  assert.equal(new RegExp(grep, 'i').test(`functional a-b.spec.ts not${text}`), false, 'a title that only ends the same is another test');
});

test('a title GitHub cut at 256 characters ends in an ellipsis and matches by its leading part', () => {
  const name = `one of ${'long '.repeat(60)}name`;
  const full = `Flaky browser test: long.spec.ts › group › ${name}`;
  const cut = `${full.slice(0, 255)}…`;
  assert.equal(cut.length, 256);
  const found = testOf(cut);
  assert.equal(found.cut, true);
  assert.ok(!found.grep.endsWith('$'), 'a cut title has no end to anchor');
  assert.ok(new RegExp(found.grep, 'i').test(`functional long.spec.ts group ${name}`), 'the whole test is found by its leading part');
  assert.equal(new RegExp(found.grep, 'i').test('functional long.spec.ts group something else'), false);
  assert.equal(testOf(full).cut, false);
});

test('a title that names no spec file and no test is no test to repeat', () => {
  assert.equal(testOf('Diagnosis: the board flickers'), null);
  assert.equal(testOf('Flaky browser test: board.spec.ts'), null, 'a file alone names no test');
  assert.equal(testOf('Flaky browser test: the board flickers › sometimes'), null);
  assert.equal(testOf(''), null);
});

test('a pull request that closes an issue labelled flaky repeats the test its title names', () => {
  const { tests, unread } = testsToRepeat('Closes #5', [flaky(5, title)]);
  assert.deepEqual(unread, []);
  assert.deepEqual(tests, [{ issue: 5, ...testOf(title) }]);
  assert.equal(REPEATS, 50);
});

test("an issue the pull request closes without the flaky label has nothing to repeat, and neither has one it does not close", () => {
  assert.deepEqual(testsToRepeat('Closes #5', [flaky(5, title, '', ['bug', 'ready-for-agent'])]), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('Closes #5', [flaky(6, title)]), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('Closes #5', []), { tests: [], unread: [] });
  assert.deepEqual(testsToRepeat('No issue is closed here', [flaky(5, title)]), { tests: [], unread: [] });
  // The checks API gives labels as objects, `gh api --jq` as names.
  assert.equal(testsToRepeat('Closes #5', [flaky(5, title, '', [{ name: 'flaky' }])]).tests.length, 1);
});

test('every line of the issue\'s "## Also records" list is repeated too, once, with its "(#n)" taken off', () => {
  const body = [
    'board.spec.ts:12 failed and then passed on CI\'s one retry.',
    '',
    '## Also records',
    '- Flaky browser test: board.spec.ts › archive › a card is archived in Arabic (#1374)',
    '- Flaky browser test: other.spec.ts › a Member sets a Brand-new thing',
    '- Flaky browser test: board.spec.ts › archive › a card is archived (#1)',
    '',
    '## Notes',
    '- Flaky browser test: not.spec.ts › not › listed',
  ].join('\r\n');
  const { tests } = testsToRepeat('Fixes #5', [flaky(5, title, body)]);
  assert.deepEqual(tests.map(item => item.title), [
    'board.spec.ts › archive › a card is archived',
    'board.spec.ts › archive › a card is archived in Arabic',
    'other.spec.ts › a Member sets a Brand-new thing',
  ]);
  assert.deepEqual([...new Set(tests.map(item => item.issue))], [5]);
});

test('two closed issues that name one test repeat it once, and a title that is no test is reported, not repeated', () => {
  const { tests, unread } = testsToRepeat('Closes #5\nCloses #6\nCloses #7', [flaky(5, title), flaky(6, title), flaky(7, 'Diagnosis: the board flickers')]);
  assert.equal(tests.length, 1);
  assert.deepEqual(tests[0].issue, 5);
  assert.deepEqual(unread, [{ issue: 7, title: 'Diagnosis: the board flickers' }]);
});

test("a pull request that closes a pull request's number, not an issue, repeats nothing", () => {
  assert.deepEqual(testsToRepeat('Closes #5', [{ ...flaky(5, title), pull_request: { url: 'x' } }]), { tests: [], unread: [] });
});

// The body edited after a run (#2545): an edit reads what the body closes, as a push does. A later edit cancels an earlier
// edit's run, so a rule that read only a gained closing line would let one pass whose run was cancelled.
test('every event of a pull request reads what its body closes, an edit too, and nothing else reads an issue', () => {
  const body = 'Closes #5';
  assert.deepEqual(issuesToRead({ event: 'pull_request', body }), [5]);
  assert.deepEqual(issuesToRead({ event: 'pull_request', body: 'A summary' }), []);
  // Nothing but a pull request has a body: the queue, main and a manual run repeat nothing here.
  for (const event of ['push', 'merge_group', 'workflow_dispatch']) assert.deepEqual(issuesToRead({ event, body }), [], event);
});

test('a test whose own title ends in "(#n)" is repeated as written, and a list line is matched with and without its merge marker', () => {
  const real = testOf('Flaky browser test: a.spec.ts › holds, with why (#1398)');
  assert.equal(real.title, 'a.spec.ts › holds, with why (#1398)');
  assert.ok(new RegExp(real.grep, 'i').test('functional a.spec.ts holds, with why (#1398)'));
  assert.equal(new RegExp(real.grep, 'i').test('functional a.spec.ts holds, with why'), false);
  const listed = testOf('Flaky browser test: a.spec.ts › holds, with why (#1398) (#77)', { merged: true });
  assert.equal(listed.title, 'a.spec.ts › holds, with why (#1398)');
  assert.ok(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398)'));
  assert.ok(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398) (#77)'));
  assert.equal(new RegExp(listed.grep, 'i').test('functional a.spec.ts holds, with why (#1398) (#78)'), false);
  const plain = testOf('Flaky browser test: a.spec.ts › holds (#77)', { merged: true });
  assert.equal(plain.title, 'a.spec.ts › holds');
  assert.ok(new RegExp(plain.grep, 'i').test('functional a.spec.ts holds'));
});

test('Playwright\'s report becomes how many repeats ran and how many failed', () => {
  const run = status => ({ status, results: [{ status: status === 'expected' ? 'passed' : 'failed' }] });
  const report = { suites: [{ title: 'a.spec.ts', specs: [], suites: [{ title: 'archive', specs: [{ title: 'a card is archived', tests: [run('expected'), run('unexpected'), run('expected')] }], suites: [] }] }] };
  assert.deepEqual(repeatCounts(report), { ran: 3, failed: 1 });
  // A test Playwright skipped ran no repeat; one that passed on a retry is flaky and counts as failed (the stage allows no retry).
  const mixed = { suites: [{ specs: [{ tests: [{ status: 'skipped', results: [] }, run('flaky'), run('expected')] }], suites: [] }] };
  assert.deepEqual(repeatCounts(mixed), { ran: 2, failed: 1 });
  assert.deepEqual(repeatCounts({}), { ran: 0, failed: 0 });
  assert.deepEqual(repeatCounts(null), { ran: 0, failed: 0 });
});

// #4674: an edit repeats only the flaky tests no run on the same head answers for, and rests on that run's answer for the
// others. A head here is its check runs: a code run (run 1) with green suites, and the `flaky-repeat` jobs a case gives it.
const tested = name => ({ issue: 5, ...testOf(`Flaky browser test: board.spec.ts › ${name}`) });
const [first, second] = [tested('a card is archived'), tested('a card is moved')];
const checkRun = (run, id, name, status = 'completed', conclusion = status === 'completed' ? 'success' : null) => ({ id, name, status, conclusion, details_url: `https://github.com/o/r/actions/runs/${run}/job/${id}` });
const repeatOf = (run, id, tests, status, conclusion) => checkRun(run, id, `flaky-repeat (${tests.map(markOf).join(' ')})`, status, conclusion);
const suites = [checkRun(1, 1, 'changes'), checkRun(1, 2, 'fast'), checkRun(1, 90, 'check')];
const EDIT = '99';
const clock = () => { let time = 0; return { now: () => time, sleep: async ms => { time += ms; } }; };
// One edit of a body that closes `tests`, on a head that shows `checks`: what it repeats, and how its code result judges.
const edit = async (tests, checks, runs = [{ id: 1, status: 'completed' }]) => {
  const { repeat, onHead } = await splitOnHead(tests, { runId: EDIT, fetchChecks: () => checks, fetchRuns: () => runs, ...clock() });
  return { repeat, verdict: judge(checks, EDIT, [], onHead.map(markOf)) };
};

test('an edit on a head whose flaky-repeat passed starts no repeat, and is green with the rest of the code result', async () => {
  const head = [...suites, repeatOf(1, 10, [first, second])];
  const { repeat, verdict } = await edit([first, second], head);
  assert.deepEqual(repeat, []);
  assert.equal(verdict.state, 'green');
  assert.match(report(verdict)[0][1], /flaky-repeat \(/);
  // A suite that failed beside it still holds the edit, and so does a later edit's own passed repeat of another run.
  assert.equal((await edit([first], [...head, checkRun(1, 11, 'database', 'completed', 'failure')])).verdict.state, 'red');
  assert.deepEqual((await edit([first], [...suites, repeatOf(2, 95, [first])])).repeat, [], 'an earlier edit run proved it');
});

test('an edit while the head still repeats the tests starts no second repeat, and takes that run\'s result', async () => {
  const running = [...suites.slice(0, 2), repeatOf(1, 10, [first], 'in_progress')];
  const { repeat, verdict } = await edit([first], running, [{ id: 1, status: 'in_progress' }]);
  assert.deepEqual(repeat, []);
  assert.equal(verdict.state, 'open');
  for (const [conclusion, state] of [['success', 'green'], ['failure', 'red']]) {
    const polls = [running, [...suites, repeatOf(1, 10, [first], 'completed', conclusion)]];
    const ended = await waitFor(() => (polls.length > 1 ? polls.shift() : polls[0]), { runId: EDIT, flakyMarks: [markOf(first)], waitSeconds: 300, ...clock() });
    assert.equal(ended.state, state, conclusion);
  }
  // A run cancelled after the edit left the tests to it proves nothing: the wait ends red and says what to rerun.
  const lost = await waitFor(() => [...suites, repeatOf(1, 10, [first], 'completed', 'cancelled')], { runId: EDIT, flakyMarks: [markOf(first)], waitSeconds: 300, ...clock() });
  assert.equal(lost.state, 'red');
  assert.match(report(lost, 300).map(([, line]) => line).join('\n'), new RegExp(`${markOf(first)} on this commit was cancelled: rerun`));
});

test('an edit that lands before the code run said what it repeats waits for it, and repeats the tests itself at the bound', async () => {
  const runs = [{ id: 1, status: 'in_progress' }, { id: 99, status: 'in_progress' }];
  const quiet = [checkRun(1, 1, 'changes', 'in_progress')];
  const after = async (...polls) => splitOnHead([first], { runId: EDIT, fetchRuns: () => runs, fetchChecks: () => (polls.length > 1 ? polls.shift() : polls[0]), ...clock() });
  assert.deepEqual((await after(quiet, quiet, [...quiet, repeatOf(1, 10, [first], 'queued')])).repeat, []);
  // The code run's body closed no flaky issue, so its job is skipped, named by the expression GitHub never filled in.
  const skipped = checkRun(1, 10, 'flaky-repeat${{ needs.changes.outputs.flaky-marks }}', 'completed', 'skipped');
  assert.deepEqual((await after(quiet, [...quiet, skipped])).repeat, [first]);
  assert.deepEqual((await after(quiet)).repeat, [first]);
  // A pull request reopened after a failed repeat repeats the tests again: the edit takes that run's answer, not the old one.
  const failed = repeatOf(3, 5, [first], 'completed', 'failure');
  let polled = 0;
  const reopened = await splitOnHead([first], { runId: EDIT, fetchRuns: () => runs, fetchChecks: () => (++polled < 3 ? [failed, ...quiet] : [failed, ...quiet, repeatOf(1, 10, [first], 'queued')]), ...clock() });
  assert.deepEqual([reopened.repeat, polled], [[], 3]);
});

test('an edit repeats the tests no run on the head has passed: a closing line added later, and a repeat a newer edit cancelled', async () => {
  const added = await edit([first, second], [...suites, repeatOf(1, 10, [first])]);
  assert.deepEqual(added.repeat, [second], 'the added line alone is repeated');
  assert.equal(added.verdict.state, 'green');
  assert.deepEqual((await edit([first], suites)).repeat, [first]);
  assert.deepEqual((await edit([first], [...suites, repeatOf(2, 95, [first], 'completed', 'cancelled')])).repeat, [first]);
  // A pass is not lost to a later cancelled repeat, and this run's own earlier attempt answers nothing.
  assert.deepEqual((await edit([first], [...suites, repeatOf(1, 10, [first]), repeatOf(2, 95, [first], 'completed', 'cancelled')])).repeat, []);
  assert.deepEqual((await edit([first], [...suites, repeatOf(EDIT, 95, [first])])).repeat, [first]);
});

test('a failed flaky-repeat on the head keeps every later edit red, and no edit repeats the test in its place', async () => {
  const head = [...suites, repeatOf(1, 10, [first], 'completed', 'failure')];
  // Each edit's own run leaves its skipped jobs on the head for the next one to read.
  for (const run of [2, 3, 4]) {
    const { repeat, verdict } = await edit([first], head);
    assert.deepEqual(repeat, [], `edit ${run}`);
    assert.equal(verdict.state, 'red', `edit ${run}`);
    assert.match(report(verdict)[0][1], /newest flaky-repeat \([0-9a-f]{8}\) result is failure/);
    head.push(checkRun(run, run * 100, 'changes'), checkRun(run, run * 100 + 1, 'fast', 'completed', 'skipped'),
      checkRun(run, run * 100 + 2, 'flaky-repeat', 'completed', 'skipped'), checkRun(run, run * 100 + 3, 'check', 'completed', 'failure'));
  }
  // Another closing line beside it turns nothing green, and a re-run of the failed job that passed does.
  const beside = await edit([first, second], head);
  assert.deepEqual([beside.repeat, beside.verdict.state], [[second], 'red']);
  assert.equal((await edit([first], [...head, repeatOf(1, 900, [first])])).verdict.state, 'green');
  // The failure is named even when the head's code run was cancelled.
  const cancelled = judge([checkRun(1, 2, 'fast', 'completed', 'cancelled'), repeatOf(1, 10, [first], 'completed', 'failure')], EDIT, [], [markOf(first)]);
  assert.match(report(cancelled)[0][1], /flaky-repeat .* is failure/);
});

test('a test keeps its mark whichever issue names it, and a mark is read whole', () => {
  assert.equal(markOf(first), markOf({ ...first, issue: 8 }));
  assert.notEqual(markOf(first), markOf({ ...first, cut: true }));
  const head = [repeatOf(1, 10, [first, second])];
  assert.equal(resultOnHead(head, markOf(second), EDIT).id, 10);
  assert.equal(resultOnHead([{ ...head[0], name: head[0].name.slice(0, -4) }], markOf(second), EDIT), null, 'a name cut short proves nothing');
  const cut = { ...head[0], conclusion: 'failure', name: `${head[0].name.slice(0, -4)}...` };
  assert.equal(resultOnHead([cut], markOf(second), EDIT)?.conclusion, 'failure', 'and hides no failure');
});

// #5097: the 50 repeats are shared between runners planned at 15 minutes or less each, by each test's own measured time.
const planned = (...names) => names.map((name, index) => ({ issue: index + 1, ...testOf(`Flaky browser test: ${name}`) }));
const totals = runners => {
  const each = {};
  for (const item of runners.flatMap(runner => runner.tests)) each[item.title] = (each[item.title] ?? 0) + item.each;
  return each;
};

test('two slow tests share their repeats between runners planned at 15 minutes or less each, 50 of each in total', () => {
  const pair = planned('member-load.spec.ts › a deliberately delayed or missing event fails the right measure', "layout-walk.spec.ts › the Plan board's pages around the board, Administrator at 1440");
  const runners = planRunners(pair);
  assert.equal(RUNNER_SECONDS, 15 * 60);
  assert.ok(runners.length > 1, 'one runner took 51 minutes');
  for (const { name, tests } of runners) assert.ok(runnerSeconds(tests) <= RUNNER_SECONDS, `${name}: ${runnerSeconds(tests)} s`);
  assert.deepEqual(totals(runners), Object.fromEntries(pair.map(item => [item.title, 50])));
  // Each runner is named by its place and by the marks of its own tests alone.
  runners.forEach(({ shard, name, tests }, index) => {
    assert.equal(shard, index + 1);
    assert.equal(name, `${index + 1}/${runners.length} (${tests.map(markOf).join(' ')})`);
  });
});

test('a quick test of a slow file is planned by its own time, and every plan gives each test its 50 repeats', () => {
  const times = { 'a.spec.ts': { quick: 5, slow: 900, 'cut short': 200 }, 'b.spec.ts': 40 };
  const [quick, slow] = planned('a.spec.ts › group › quick', 'a.spec.ts › slow');
  assert.equal(planRunners([quick], times).length, 1);
  // One pass of the slow one is longer than a runner: a repeat is not split, so each runner takes one pass.
  const passes = planRunners([slow], times);
  assert.deepEqual([passes.length, Math.max(...passes.map(({ tests }) => tests[0].each))], [13, 4]);
  // A cut title is planned by the tests it starts, one no longer measured by its file's mean, a new file by the middle one.
  assert.ok(planRunners(planned('a.spec.ts › cut…'), times).length > 1);
  const all = [quick, slow, ...planned('a.spec.ts › cut…', 'a.spec.ts › renamed', 'b.spec.ts › whole', 'new.spec.ts › unmeasured')];
  for (const measured of [times, {}]) assert.deepEqual(Object.values(totals(planRunners(all, measured))), all.map(() => 50));
  assert.deepEqual(planRunners([]), []);
  assert.throws(() => planRunners(Array.from({ length: 20 }, () => slow), times), /260 runners, past GitHub's 256/);
});

// One run's runners on the head, as `[tests, status, conclusion]` each.
const runnersOf = (run, id, ...parts) => parts.map(([tests, status, conclusion], index) => checkRun(run, id + index, `flaky-repeat ${index + 1}/${parts.length} (${tests.map(markOf).join(' ')})`, status, conclusion));

test('an edit reads a test from every runner that repeated it: one failure is its answer, and a pass needs them all', async () => {
  const passed = await edit([first, second], [...suites, ...runnersOf(1, 10, [[first]], [[first, second]])]);
  assert.deepEqual([passed.repeat, passed.verdict.state], [[], 'green']);
  // Whichever runner failed, first or last, beside a pass or one still running, every edit stays red and repeats nothing.
  for (const parts of [[[[first], 'completed', 'failure'], [[first]]], [[[first]], [[first], 'completed', 'failure']], [[[first], 'completed', 'failure'], [[first], 'in_progress']]]) {
    const { repeat, verdict } = await edit([first], [...suites, ...runnersOf(1, 10, ...parts)]);
    assert.deepEqual([repeat, verdict.state], [[], 'red']);
  }
  // A failure is of the tests its runner names; the other test of the run passed.
  const apart = await edit([second], [...suites, ...runnersOf(1, 10, [[first], 'completed', 'failure'], [[second]])]);
  assert.deepEqual([apart.repeat, apart.verdict.state], [[], 'green']);
  // One still running holds the edit; one cancelled leaves the 50 unproven, so the edit repeats the test.
  const open = await edit([first], [...suites, ...runnersOf(1, 10, [[first], 'in_progress'], [[first]])]);
  assert.deepEqual([open.repeat, open.verdict.state], [[], 'open']);
  assert.deepEqual((await edit([first], [...suites, ...runnersOf(1, 10, [[first]], [[first], 'completed', 'cancelled'])])).repeat, [first]);
  // A re-run of the failed runner alone answers for it, beside the passes of the first attempt.
  const failed = runnersOf(1, 10, [[first]], [[first], 'completed', 'failure']);
  assert.equal((await edit([first], [...suites, ...failed, { ...failed[1], id: 900, conclusion: 'success' }])).verdict.state, 'green');
  // "Re-run all jobs" plans again: the newest plan's runners answer, whether it has fewer of them or other tests on each.
  const again = (...parts) => runnersOf(1, 900, ...parts);
  assert.equal((await edit([first], [...suites, ...failed, ...again([[first]])])).verdict.state, 'green');
  assert.equal((await edit([first], [...suites, ...failed, ...again([[first]], [[second], 'completed', 'failure'])])).verdict.state, 'green');
  assert.equal((await edit([first], [...suites, ...again([[first], 'completed', 'failure']), ...runnersOf(1, 10, [[first]], [[first]])])).verdict.state, 'red');
  // A newer run's pass answers over an older run's failure, and an older pass is not lost to a newer cancelled runner.
  assert.equal((await edit([first], [...suites, ...failed, ...runnersOf(2, 95, [[first]], [[first]])])).verdict.state, 'green');
  assert.deepEqual((await edit([first], [...suites, ...runnersOf(1, 10, [[first]], [[first]]), ...runnersOf(2, 95, [[first]], [[first], 'completed', 'cancelled'])])).repeat, []);
});

test('a run whose runners are not all on the head yet has not answered, and a runner\'s cut name hides no failure', async () => {
  const all = runnersOf(1, 10, [[first]], [[first], 'in_progress']);
  assert.equal(resultOnHead(all.slice(0, 1), markOf(first), EDIT), null);
  let polled = 0;
  const waited = await splitOnHead([first], { runId: EDIT, fetchRuns: () => [{ id: 1, status: 'in_progress' }], fetchChecks: () => (++polled < 3 ? all.slice(0, 1) : all), ...clock() });
  assert.deepEqual([waited.repeat, polled], [[], 3]);
  const cut = (status, conclusion) => [all[0], { ...checkRun(1, 11, `flaky-repeat 2/2 (${markOf(second)} ${markOf(first).slice(0, 5)}...`, status, conclusion) }];
  assert.equal(resultOnHead(cut('completed', 'failure'), markOf(first), EDIT).conclusion, 'failure');
  assert.equal(resultOnHead(cut('in_progress'), markOf(first), EDIT).status, 'in_progress');
  assert.equal(resultOnHead(cut('completed', 'cancelled'), markOf(first), EDIT), null);
  assert.equal(resultOnHead(cut('completed', 'success'), markOf(first), EDIT).conclusion, 'success');
});

// The command lines, with a stand-in `gh` and `npx` first on the PATH: the plan reads each closed issue once and writes
// its two answers; the run repeats each test 50 times with no retry and says how many repeats ran and failed.
const stubbed = (name, script) => {
  const dir = mkdtempSync(join(tmpdir(), 'flaky-repeat-test-'));
  writeFileSync(join(dir, name), `#!/usr/bin/env node\n${script}`, { mode: 0o755 });
  return dir;
};
const script = resolve('scripts/flaky-repeat.mjs');
const issues = {
  5: { number: 5, title, body: '## Also records\n- Flaky browser test: board.spec.ts › archive › a card is archived in Arabic (#1374)', labels: ['flaky'], pull_request: null },
  6: { number: 6, title: 'Some bug', body: '', labels: ['bug'], pull_request: null },
};

test('plan reads each closed issue once and answers flaky-repeat and the tests, or false for a pull request that closes none', () => {
  const dir = stubbed('gh', `
    const fs = require('node:fs');
    const path = process.argv[3];
    fs.appendFileSync(process.env.READS, path + '\\n');
    if (path.includes('/check-runs')) { console.log(process.env.CHECKS ?? ''); process.exit(process.env.CHECKS === undefined ? 1 : 0); }
    if (path.includes('/runs?')) { console.log('{"id":1,"status":"completed"}'); process.exit(0); }
    const issue = ${JSON.stringify(issues)}[process.argv[3].split('/').pop()];
    if (!issue) { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
    console.log(JSON.stringify(issue));`);
  const out = join(dir, 'output');
  const reads = join(dir, 'reads');
  const plan = (env) => {
    writeFileSync(out, '');
    writeFileSync(reads, '');
    const result = spawnSync(process.execPath, [script, 'plan'], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_OUTPUT: out, READS: reads, REPO: 'example/app', EVENT_NAME: 'pull_request', EVENT_ACTION: 'opened', HEAD_SHA: 'abc', RUN_ID: EDIT, ...env } });
    return { status: result.status, log: result.stdout + result.stderr, output: readFileSync(out, 'utf8'), reads: readFileSync(reads, 'utf8').split('\n').filter(Boolean) };
  };
  const closing = plan({ PR_BODY: 'Closes #5, closes #6 and closes #404' });
  assert.equal(closing.status, 0, closing.log);
  assert.deepEqual(closing.reads, [5, 6, 404].map(number => `repos/example/app/issues/${number}`), 'one read per closed issue');
  const [flag, runners, onHead] = closing.output.trim().split('\n');
  const [runner, ...more] = JSON.parse(runners.replace('flaky-runners=', ''));
  assert.deepEqual(more, [], 'two quick tests share one runner');
  const marks = runner.tests.map(markOf);
  assert.equal(runner.name, `1/1 (${marks.join(' ')})`, 'the runner\'s name carries each test\'s mark');
  assert.equal(onHead, 'flaky-on-head=');
  assert.equal(flag, 'flaky-repeat=true');
  assert.deepEqual(runner.tests.map(item => [item.title, item.each]), [['board.spec.ts › archive › a card is archived', 50], ['board.spec.ts › archive › a card is archived in Arabic', 50]]);
  assert.match(closing.log, /#5 is labelled flaky: 2 test\(s\) to repeat 50 times/);
  const none = plan({ PR_BODY: 'Closes #6' });
  const nothing = 'flaky-repeat=false\nflaky-runners=[]\nflaky-on-head=\n';
  assert.equal(none.output, nothing);
  assert.deepEqual(none.reads, [`repos/example/app/issues/${6}`]);
  // A pull request with no closing line, the queue and main read nothing at all.
  assert.deepEqual(plan({ PR_BODY: 'A summary' }).reads, []);
  const queue = plan({ EVENT_NAME: 'merge_group', EVENT_ACTION: '', PR_BODY: '' });
  assert.deepEqual([queue.output, queue.reads], [nothing, []]);
  // An edit alone reads the head's check runs (#4674) and repeats only what they do not answer for.
  const edited = env => plan({ EVENT_ACTION: 'edited', PR_BODY: 'Closes #5\nSummary', ...env });
  assert.equal(edited({ CHECKS: '' }).output, closing.output, 'an empty head answers for nothing');
  const passed = JSON.stringify(checkRun(1, 10, `flaky-repeat (${marks[0]})`));
  const rest = edited({ CHECKS: passed });
  assert.match(rest.output, new RegExp(`^flaky-repeat=true\n.*"1/1 \\(${marks[1]}\\)".*in Arabic.*\nflaky-on-head=${marks[0]}\n$`));
  assert.ok(rest.reads.includes('repos/example/app/commits/abc/check-runs?per_page=100&filter=all'), rest.reads.join('\n'));
  assert.equal(edited({ CHECKS: JSON.stringify(checkRun(1, 10, `flaky-repeat (${marks.join(' ')})`)) }).output, `flaky-repeat=false\nflaky-runners=[]\nflaky-on-head=${marks.join(' ')}\n`);
  // Check runs that cannot be read fail the plan; a push, and an edit that retargets the pull request, never read them.
  assert.notEqual(edited({}).status, 0);
  for (const env of [{}, { EVENT_ACTION: 'edited', BASE_FROM: 'main' }]) assert.equal(plan({ PR_BODY: 'Closes #5', CHECKS: passed, ...env }).output, closing.output);
});

test('plan fails when an issue cannot be read, so a flaky issue is never passed over unread', () => {
  const dir = stubbed('gh', "console.error('gh: HTTP 502'); process.exit(1);");
  const result = spawnSync(process.execPath, [script, 'plan'], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, REPO: 'example/app', EVENT_NAME: 'pull_request', EVENT_ACTION: 'opened', PR_BODY: 'Closes #5' } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /reading #5 failed/);
});

test('run repeats each test 50 times with no retry, says how many repeats ran and failed, and exits 1 when one failed', () => {
  // A stand-in Playwright: --list answers the test count its grep names, a run writes the report it was asked for.
  const dir = stubbed('npx', `
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(process.env.CALLS, args.join(' ') + '\\n');
    const grep = args[args.indexOf('--grep') + 1];
    const count = grep.includes('gone') ? 0 : 1;
    const test = status => ({ status, results: [{ status: status === 'expected' ? 'passed' : 'failed' }] });
    if (args.includes('--list')) { console.log(JSON.stringify({ suites: [{ specs: [], suites: [{ specs: Array.from({ length: count }, () => ({ tests: [{ status: 'skipped', results: [] }] })) }] }] })); process.exit(0); }
    const failing = grep.includes('breaks');
    const repeats = Number(args.find(arg => arg.startsWith('--repeat-each=')).split('=')[1]);
    const tests = Array.from({ length: repeats }, (_, index) => test(failing && index === 3 ? 'unexpected' : 'expected'));
    fs.writeFileSync(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE, JSON.stringify({ suites: [{ specs: [{ tests }] }] }));
    process.exit(failing ? 1 : 0);`);
  const calls = join(dir, 'calls');
  const file = join(dir, 'tests.json');
  const repeat = (items, share = {}) => {
    writeFileSync(calls, '');
    writeFileSync(file, JSON.stringify(items.map((item, index) => ({ issue: index + 1, ...testOf(item), ...share }))));
    const result = spawnSync(process.execPath, [script, 'run', file], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, CALLS: calls } });
    return { status: result.status, log: result.stdout + result.stderr, calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean) };
  };
  const clean = repeat(['a.spec.ts › holds']);
  assert.equal(clean.status, 0, clean.log);
  assert.match(clean.log, /50 of 50 repeats ran, 0 failed/);
  assert.ok(clean.calls.some(call => call.includes('--repeat-each=50') && call.includes('--retries=0')), clean.calls.join('\n'));
  assert.ok(clean.calls.some(call => call.includes('--list') && call.includes('--pass-with-no-tests')), 'a title no test has lists nothing without failing the listing');
  assert.ok(clean.calls.every(call => !/--retries=[1-9]/.test(call)), 'no retry');
  assert.match(clean.log, /\| #1 \| a\.spec\.ts › holds \| passed \| 50 \| 0 \|/);
  const broken = repeat(['a.spec.ts › holds', 'b.spec.ts › breaks']);
  assert.equal(broken.status, 1);
  assert.match(broken.log, /50 of 50 repeats ran, 1 failed/);
  assert.match(broken.log, /\| #2 \| b\.spec\.ts › breaks \| failed \| 50 \| 1 \|/);
  // A runner repeats its own share of the 50 (#5097), with no retry either, and one failed repeat of it fails the runner.
  const share = repeat(['a.spec.ts › holds'], { each: 12 });
  assert.equal(share.status, 0, share.log);
  assert.match(share.log, /12 of 12 repeats ran, 0 failed/);
  assert.ok(share.calls.some(call => call.includes('--repeat-each=12 --retries=0')), share.calls.join('\n'));
  assert.equal(repeat(['b.spec.ts › breaks'], { each: 12 }).status, 1);
  // A test that no longer exists has nothing to repeat: it is named in a warning and fails nothing.
  const gone = repeat(['a.spec.ts › gone']);
  assert.equal(gone.status, 0, gone.log);
  assert.match(gone.log, /::warning::#1: no test is titled "a\.spec\.ts › gone" any more/);
  assert.ok(gone.calls.every(call => call.includes('--list')), 'it is never run');
});

test('a cut title that moved to a list with its merge marker is still matched by its leading part', () => {
  const name = `one of ${'long '.repeat(60)}name`;
  const cutTitle = `long.spec.ts › group › ${name}`.slice(0, 255);
  const line = `Flaky browser test: ${cutTitle}… (#1374)`;
  const found = testOf(line, { merged: true });
  assert.equal(found.cut, true);
  assert.ok(!found.grep.endsWith('$'));
  assert.ok(new RegExp(found.grep, 'i').test(`functional long.spec.ts group ${name}`));
  // An issue's own title keeps a "(#n)" it ends in, so the same text as an issue title is no cut one.
  assert.equal(testOf('Flaky browser test: a.spec.ts › holds… (#5)').cut, false);
});

test('an exact title and a merged cut title with the same text are two selectors, and both are repeated', () => {
  const body = ['## Also records', '', '- a.spec.ts › holds… (#5)'].join('\n');
  const { tests } = testsToRepeat('Closes #7', [flaky(7, 'Flaky browser test: a.spec.ts › holds', body)]);
  assert.equal(tests.length, 2);
  assert.deepEqual(tests.map(test => test.cut), [false, true]);
  // The ellipsis a merged line ends in is read as a cut, whose leading part also matches a test that ends in `…`.
  assert.ok(new RegExp(tests[1].grep, 'i').test('functional a.spec.ts holds…'));
});
