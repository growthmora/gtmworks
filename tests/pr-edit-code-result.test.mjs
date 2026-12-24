import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { REPEAT_BY_HAND, judge, report, waitFor } from '../scripts/pr-edit-code-result.mjs';

// #2407: a title or body edited alone runs no suite (scripts/ci-verdict.mjs), so `check` reads the commit's code result
// before it can pass: the newest suite result that is not skipped and not this run's own must be green, and a failed one
// fails the edit; a cancelled run counts only when no other run tested the head (#2866). This is what stops an edit from
// turning a code failure green. #2443: a result still running is not a failure — GitHub judges a workflow's newest check
// suite on the commit and the edit's is the newest, so the edit waits for the code run it raced, bounded, and passes on that run's finished green.
const job = (id, name, status, conclusion) => ({ id, name, status, conclusion, details_url: `https://github.com/o/r/actions/runs/1/job/${id}` });
const own = (id, name, status, conclusion) => ({ ...job(id, name, status, conclusion), details_url: `https://github.com/o/r/actions/runs/99/job/${id}` });
const green = [
  own(1, 'changes', 'completed', 'success'),
  job(2, 'fast', 'completed', 'success'),
  job(3, 'integration (light)', 'completed', 'success'),
  job(4, 'database', 'completed', 'skipped'),
  own(5, 'integration', 'completed', 'skipped'),
  // The code run's own verdict job, registered once every job it needs has finished (#2648).
  job(100, 'check', 'completed', 'success'),
];
const decide = checks => judge(checks, '99');
const errors = (verdict, waitSeconds) => report(verdict, waitSeconds).filter(([stream]) => stream === 'error').map(([, line]) => line);
const clock = () => {
  let ms = 0;
  return { now: () => ms, sleep: slept => { ms += slept; } };
};
const snapshots = (...answers) => {
  let calls = 0;
  return { fetch: () => answers[Math.min(calls++, answers.length - 1)], calls: () => calls };
};
// The command the step runs, with a `gh` stub in front of PATH that prints the snapshot: the exit status and the log
// line are part of what `check` reads, so they are proved through the real process and not only through judge/report.
const script = resolve('scripts/pr-edit-code-result.mjs');
const command = (checks, { head = 'abc', env = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-edit-code-result-'));
  const fixture = join(dir, 'checks.jsonl');
  const output = join(dir, 'output');
  writeFileSync(fixture, checks.map(check => JSON.stringify(check)).join('\n'));
  writeFileSync(output, '');
  // The workflow runs read answers no cancelled run, the pull request read answers its head (#3540), and the check runs
  // read answers the snapshot.
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\ncase "$2" in *actions/runs*) exit 0 ;; */pulls/*) echo "$PR_HEAD"; exit 0 ;; esac\ncat "$CHECKS"\n', { mode: 0o755 });
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, CHECKS: fixture, PR_HEAD: head, GITHUB_OUTPUT: output, REPO: 'o/r', HEAD_SHA: 'abc', RUN_ID: '99', PR_NUMBER: '7', EDIT_WAIT_SECONDS: '0', ...env },
  });
  const answer = { ...result, output: readFileSync(output, 'utf8') };
  rmSync(dir, { recursive: true, force: true });
  return answer;
};

test('a commit whose suites are green passes, and the edit\'s own check runs are no evidence', () => {
  const verdict = decide(green);
  assert.equal(verdict.state, 'green');
  assert.match(report(verdict)[0][1], /suites are green: fast, integration \(light\)/);
  // This run's own results are left out, so a run alone on the commit has no code result.
  const alone = decide([own(1, 'changes', 'completed', 'success'), own(6, 'check', 'completed', 'success')]);
  assert.equal(alone.state, 'none');
  assert.match(errors(alone)[0], /no finished code result/);
});

test('a failed suite fails the edit and is named, and a cancelled one alone fails at the bound', async () => {
  assert.equal(decide([...green, job(7, 'node (2)', 'completed', 'failure')]).state, 'red', 'a shard of the node tests is judged (#4182)');
  const failed = decide([...green, job(7, 'fast', 'completed', 'failure')]);
  assert.equal(failed.state, 'red');
  assert.ok(errors(failed).some(line => line.includes('newest fast result is failure')));
  // #2866: the code run's cancelled suite is no result to judge while another run might come; with none, the bound is red.
  const { fetch } = snapshots([...green, job(7, 'fast', 'completed', 'cancelled')]);
  const cancelled = await waitFor(fetch, { runId: '99', waitSeconds: 0, ...clock() });
  assert.equal(cancelled.state, 'red');
  assert.ok(errors(cancelled).some(line => line.includes('newest fast result is cancelled, rerun the code')));
});

// The race #2443, and the test that is red before its fix: fast is still running when the edit's own check starts, and
// the code run turns green after it. Treating a running suite as a failure fails this edit and leaves the required check
// red, because the edit's suite is the newest on the commit and the code run's green never replaces it.
test('an edit that arrives while the suites run waits for them, and passes on their green', async () => {
  const running = [...green.filter(check => check.name !== 'fast'), job(7, 'fast', 'in_progress', null)];
  assert.equal(decide(running).state, 'open', 'a running suite is undecided, not red');
  const { fetch, calls } = snapshots(running, green);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 120, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'green', 'the edit rests on the code run\'s finished green');
  assert.equal(calls(), 2, 'the edit read the check runs again');
});

test('the wait is bounded, and a suite still running when it runs out fails the edit and is named', async () => {
  const { fetch, calls } = snapshots([job(7, 'fast', 'in_progress', null)]);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 30, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(verdict.waitedOut, true);
  assert.match(errors(verdict, 30)[0], /waited its whole 1 minute/);
  assert.ok(errors(verdict, 30).some(line => line.includes('newest fast result is in_progress')), 'the result still running is named');
  assert.equal(calls(), 4, 'one poll every ten seconds for thirty, then the bound');
});

// #2567: an edit that lands before the code run has registered any judged job reads an empty commit; that is not yet a
// result, so it waits like a running suite, and only a bound that runs out with nothing there fails with the no-result line.
test('an edit that arrives before the code run registers any job waits for it, and passes on its green', async () => {
  const empty = [own(1, 'changes', 'completed', 'success')];
  assert.equal(decide(empty).state, 'none');
  const running = [...empty, job(7, 'fast', 'in_progress', null)];
  const { fetch, calls } = snapshots(empty, running, green);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 120, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'green');
  assert.equal(calls(), 3, 'empty, then running, then green');
});

test('a commit that still has no judged result when the bound runs out fails with the no-result line', async () => {
  const { fetch, calls } = snapshots([own(1, 'changes', 'completed', 'success')]);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 30, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(verdict.waitedOut, true);
  assert.equal(errors(verdict, 30).length, 1);
  assert.match(errors(verdict, 30)[0], /no finished code result/);
  assert.equal(calls(), 4, 'one poll every ten seconds for thirty, then the bound');
});

// #2866: a cancelled run is no code result while another code run exists for the head. An edit run that a later edit
// cancelled leaves its `changes` cancelled on the commit; the push run beside it is still running, so the edit waits for
// it and passes on its green, with no red read in between.
const runJob = (run, id, name, status, conclusion) => ({ id, name, status, conclusion, details_url: `https://github.com/o/r/actions/runs/${run}/job/${id}` });
test('a cancelled edit run beside a running push run waits for the push run, and passes on its green', async () => {
  const cancelledEdit = [runJob(50, 30, 'changes', 'completed', 'cancelled'), runJob(50, 31, 'check', 'completed', 'failure')];
  const running = [...cancelledEdit, runJob(60, 40, 'changes', 'completed', 'success'), runJob(60, 41, 'fast', 'in_progress', null)];
  const done = [...running.filter(check => check.id !== 41), runJob(60, 41, 'fast', 'completed', 'success'), runJob(60, 42, 'check', 'completed', 'success')];
  const states = [];
  let calls = 0;
  const answers = [cancelledEdit, running, done];
  const fetch = () => {
    const checks = answers[Math.min(calls++, answers.length - 1)];
    states.push(decide(checks).state);
    return checks;
  };
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 300, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'green');
  assert.deepEqual(states, ['cancelled', 'open', 'green'], 'no red read in between');
  assert.deepEqual([...verdict.latest.keys()].sort(), ['changes', 'fast'], 'the push run\'s own results, not the cancelled run\'s');
});

test('a cancelled run counts only when no other code run exists for the head, and then reads "cancelled, rerun the code"', async () => {
  // Another finished code run on the head answers, and the cancelled one is not read, however newer its ids are.
  assert.equal(decide([...green, runJob(70, 80, 'fast', 'completed', 'cancelled')]).state, 'green');
  assert.equal(decide([job(2, 'fast', 'completed', 'failure'), runJob(70, 80, 'fast', 'completed', 'success'), runJob(70, 81, 'database', 'completed', 'cancelled')]).state, 'red', 'the cancelled run\'s green hides no red');
  // A re-run of a cancelled job inside the same run makes that run whole again.
  assert.equal(decide([runJob(70, 80, 'fast', 'completed', 'cancelled'), runJob(70, 90, 'fast', 'completed', 'success'), runJob(70, 91, 'check', 'completed', 'success')]).state, 'green');
  // The cancelled run alone: the edit waits for a code run to come, and at the bound names the cancel.
  const alone = [runJob(70, 80, 'fast', 'completed', 'cancelled'), runJob(70, 81, 'changes', 'completed', 'success')];
  assert.equal(decide(alone).state, 'cancelled');
  const { fetch, calls } = snapshots(alone);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 30, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(calls(), 4, 'waited like an empty commit');
  assert.deepEqual(errors(verdict, 30), ["The commit's newest fast result is cancelled, rerun the code: no other run tested the head, so an edit alone has nothing to rest on."]);
});

// An edit run tested no code: its `changes` passes and its suites skip, so it is no code result whether it finished or
// was cancelled, and a code run with a real failure stays red though another of its jobs was cancelled (#2866).
test('an edit run is never the code result, and a failure beside a cancelled job in the same run still reads red', () => {
  const editRun = run => [runJob(run, run * 10, 'changes', 'completed', 'success'), runJob(run, run * 10 + 1, 'fast', 'completed', 'skipped'), runJob(run, run * 10 + 2, 'edit-code-result', 'completed', 'failure')];
  const cancelledPush = [runJob(60, 600, 'changes', 'completed', 'success'), runJob(60, 601, 'fast', 'completed', 'cancelled')];
  assert.equal(decide([...cancelledPush, ...editRun(70)]).state, 'cancelled', 'a finished edit run hides no cancel');
  assert.equal(decide([...cancelledPush, runJob(70, 700, 'changes', 'completed', 'success'), runJob(70, 701, 'edit-code-result', 'completed', 'cancelled')]).state, 'cancelled', 'nor one a later edit cancelled');
  const failed = decide([runJob(60, 600, 'fast', 'completed', 'failure'), runJob(60, 601, 'database', 'completed', 'cancelled'), runJob(80, 800, 'fast', 'completed', 'success')]);
  assert.equal(failed.state, 'red');
  assert.ok(errors(failed).some(line => line.includes('newest fast result is failure') || line.includes('newest database result is cancelled')));
});

// #2648: `changes` passing is not the code run finishing. The jobs that need it register only once it has passed, and
// integration and the install areas only once the image has, so a snapshot can hold every job registered so far green
// while one the run still owes is missing. The code run's own `check` needs every judged job and runs always, so it
// registers only when they have all finished: a code run is final once its `check` is newer than each of its judged results.
test('a code run whose dependent jobs have not registered yet is waited for, and passes once they register and finish', async () => {
  const changes = [runJob(60, 600, 'changes', 'completed', 'success')];
  const imageGreen = [...changes, runJob(60, 601, 'fast', 'completed', 'success'), runJob(60, 602, 'image', 'completed', 'success')];
  const integrating = [...imageGreen, runJob(60, 603, 'integration (light)', 'in_progress', null)];
  const integrated = [...imageGreen, runJob(60, 603, 'integration (light)', 'completed', 'success')];
  const done = [...integrated, runJob(60, 604, 'check', 'completed', 'success')];
  for (const [snapshot, name] of [[changes, 'changes alone'], [imageGreen, 'integration not yet registered'], [integrated, 'every job finished, check not yet registered']]) {
    assert.equal(decide(snapshot).state, 'open', name);
  }
  const states = [];
  let calls = 0;
  const fetch = () => {
    const checks = [changes, imageGreen, integrating, integrated, done][Math.min(calls++, 4)];
    states.push(decide(checks).state);
    return checks;
  };
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 600, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'green');
  assert.deepEqual(states, ['open', 'open', 'open', 'open', 'green']);
  assert.deepEqual([...verdict.latest.keys()].sort(), ['changes', 'fast', 'image', 'integration (light)']);
});

test('a code run that has not finished its jobs when the bound runs out fails the edit and is named', async () => {
  const { fetch } = snapshots([runJob(60, 600, 'changes', 'completed', 'success'), runJob(60, 601, 'fast', 'completed', 'success')]);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 30, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(verdict.waitedOut, true);
  assert.deepEqual(errors(verdict, 30), [
    'The edit waited its whole 1 minute for the commit\'s code run, which is still running.',
    'The commit\'s code run 60 had not finished its jobs when the wait ran out: it has registered changes, fast so far.',
  ]);
});

test('a re-run job newer than the run\'s verdict waits for the verdict to register again', () => {
  const rerun = [...green.filter(check => check.name !== 'fast'), job(120, 'fast', 'completed', 'success')];
  assert.equal(decide(rerun).state, 'open', 'the re-run\'s check has not registered yet');
  assert.equal(decide([...rerun, job(121, 'check', 'in_progress', null)]).state, 'green', 'a check registered after every job it needs');
});

// #4536: a skipped matrix registers one job under its unexpanded name at the same moment as the run's `check`, and either
// can get the higher id. A skipped job owes no result, so it never holds a finished run open (seen on #4531's manual run).
test('a skipped install job registered after a manual run\'s check does not hold the finished run open (#4536)', async () => {
  const jobs = [runJob(70, 700, 'changes', 'completed', 'success'), runJob(70, 701, 'fast', 'completed', 'success'),
    runJob(70, 702, 'image', 'completed', 'success'), runJob(70, 703, 'integration (1)', 'completed', 'success')];
  const skipped = runJob(70, 705, 'install-${{ matrix.area }}', 'completed', 'skipped');
  const manual = [{ id: 70, conclusion: 'success', display_title: 'CI, whole suite by hand', event: 'workflow_dispatch' }];
  const finished = [...jobs, runJob(70, 704, 'check', 'completed', 'success'), skipped];
  assert.equal(judge(finished, '99', manual).state, 'green');
  assert.equal((await waitFor(() => finished, { runId: '99', fetchRuns: () => manual, ...clock() })).state, 'green');
  // The skipped job is no finish of its own: without its `check`, or with a job re-run after it, the run still owes one.
  assert.equal(judge([...jobs, skipped], '99', manual).state, 'open', 'its check has not registered yet');
  assert.equal(judge([...finished, runJob(70, 706, 'fast', 'completed', 'success')], '99', manual).state, 'open', 'a re-run job waits for the check to register again');
});

// #2648: a run cancelled after `image` passed and before integration started leaves fast and image green, integration
// skipped by `!cancelled()`, and its `check` registered all the same (`always()`). Only the workflow run's own conclusion
// names the cancel, so the head's cancelled runs are read beside the check runs and such a run is no green.
test('a run cancelled between two jobs, its registered jobs all green, is cancelled and not green', async () => {
  const cancelledBetween = [runJob(60, 600, 'changes', 'completed', 'success'), runJob(60, 601, 'fast', 'completed', 'success'),
    runJob(60, 602, 'image', 'completed', 'success'), runJob(60, 603, 'integration', 'completed', 'skipped'), runJob(60, 604, 'check', 'completed', 'failure')];
  assert.equal(judge(cancelledBetween, '99').state, 'green', 'the check runs alone cannot tell');
  assert.equal(judge(cancelledBetween, '99', [{ id: 60, conclusion: 'cancelled' }]).state, 'cancelled');
  assert.equal(judge(cancelledBetween, '99', [{ id: '60', conclusion: 'cancelled' }]).state, 'cancelled', 'a run id read as text');
  // Beside another finished code run, it is left out like any cancelled run.
  assert.equal(judge([...green, ...cancelledBetween], '99', [{ id: 60, conclusion: 'cancelled' }]).state, 'green');
  // A real failure in the cancelled run still reads red.
  assert.equal(judge([...cancelledBetween, runJob(60, 605, 'database', 'completed', 'failure')], '99', [{ id: 60, conclusion: 'cancelled' }]).state, 'red');
  const { fetch } = snapshots(cancelledBetween);
  const verdict = await waitFor(fetch, { runId: '99', fetchRuns: () => [{ id: 60, conclusion: 'cancelled' }], waitSeconds: 30, everySeconds: 10, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.ok(errors(verdict, 30).every(line => line.includes('rerun the code')), 'the bound names the cancel');
});

// #2881: an edit run is told apart without its `edit-code-result` conclusion. `fast` runs in every code run whose `changes`
// passed, and skips only on an edit or a cancel, so a run whose `changes` passed and whose `fast` skipped tested no code;
// an edit run a later edit cancelled leaves its `edit-code-result` skipped or never registered, and is no code result either.
test('a cancelled edit run whose edit-code-result skipped or never registered is no code result', () => {
  const cancelledPush = [runJob(60, 600, 'changes', 'completed', 'success'), runJob(60, 601, 'fast', 'completed', 'cancelled'), runJob(60, 602, 'check', 'completed', 'failure')];
  const cancelledEdit = [runJob(70, 700, 'changes', 'completed', 'success'), runJob(70, 701, 'fast', 'completed', 'skipped'), runJob(70, 703, 'check', 'completed', 'failure')];
  const skipped = runJob(70, 702, 'edit-code-result', 'completed', 'skipped');
  assert.equal(decide([...cancelledPush, ...cancelledEdit, skipped]).state, 'cancelled', 'edit-code-result skipped');
  assert.equal(decide([...cancelledPush, ...cancelledEdit]).state, 'cancelled', 'edit-code-result never registered');
  assert.equal(decide([...cancelledEdit, skipped]).state, 'none', 'alone, it is no result at all');
  // The edit run still running is no code result either, by its own job.
  assert.equal(decide([...cancelledPush, runJob(70, 700, 'changes', 'completed', 'success'), runJob(70, 702, 'edit-code-result', 'in_progress', null)]).state, 'cancelled');
});

// A code run cancelled as `changes` passed can have started `database` and skipped `fast`: it tested code, so its failure
// is no edit run's and still reads red beside an older green run (CodeRabbit on #2972).
test('a cancelled code run whose fast skipped but another judged job ran is still a code run', () => {
  const cancelledCode = [runJob(70, 700, 'changes', 'completed', 'success'), runJob(70, 701, 'fast', 'completed', 'skipped'),
    runJob(70, 702, 'database', 'completed', 'failure'), runJob(70, 703, 'check', 'completed', 'failure')];
  const verdict = judge([...green, ...cancelledCode], '99', [{ id: 70, conclusion: 'cancelled' }]);
  assert.equal(verdict.state, 'red');
  assert.ok(errors(verdict).some(line => line.includes('newest database result is failure')));
});

test('a failed suite fails at once, even while another is still running', async () => {
  const { fetch, calls } = snapshots([job(2, 'fast', 'completed', 'failure'), job(3, 'database', 'in_progress', null)]);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: 300, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(calls(), 1, 'no waiting over a decided failure');
});

test('a wait bound that is not a number judges at once instead of never reaching it', async () => {
  const { fetch, calls } = snapshots([job(7, 'fast', 'in_progress', null)]);
  const verdict = await waitFor(fetch, { runId: '99', waitSeconds: Number.NaN, everySeconds: Number.NaN, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(verdict.waitedOut, true);
  assert.equal(calls(), 1);
});

test('an edit run\'s skipped result never hides the code run\'s red, and a newer green re-run wins', () => {
  const red = [...green.filter(check => check.name !== 'fast'), job(2, 'fast', 'completed', 'failure')];
  assert.equal(decide([...red, job(20, 'fast', 'completed', 'skipped')]).state, 'red', 'a skipped edit run after the red');
  assert.equal(decide([...red, job(20, 'fast', 'completed', 'success')]).state, 'green', 'a re-run that is green');
  assert.equal(decide([...green, job(20, 'fast', 'completed', 'failure')]).state, 'red', 'a re-run that is red');
});

test('the code run\'s own text steps are no evidence, and neither are the jobs `check` does not judge', () => {
  // The code run whose title or body step failed, with green suites, is exactly what a text edit re-reads.
  assert.equal(decide([...green, job(8, 'check', 'completed', 'failure')]).state, 'green');
  // A cache-warming job, the flaky record, the profile size, the dispatcher's review and other workflows judge nothing.
  for (const [id, name] of [[9, 'supabase-images'], [10, 'flaky-record'], [11, 'install-measure'], [12, 'budgets'], [13, 'review'], [14, 'compare']]) {
    assert.equal(decide([...green, job(id, name, 'completed', 'failure')]).state, 'green', name);
  }
  // The install proof's areas, the integration matrix's legs and the repeated specs stage are judged one by one.
  assert.equal(decide([...green, job(15, 'install-companies', 'completed', 'success')]).state, 'green');
  assert.equal(decide([...green, job(15, 'install-companies', 'completed', 'failure')]).state, 'red');
  assert.equal(decide([...green, job(15, 'install-companies', 'completed', 'cancelled')]).state, 'cancelled');
  // The lane run by hand (#3708, #3709) measures the install's floor and `check` does not need it: a dispatched run of
  // it on the head, still running or failed, decides no edit, while an install area beside it still does. That run's own
  // `check` does not need the lane, so it registers while the lane still runs.
  const lane = (status, conclusion) => [runJob(7, 30, 'changes', 'completed', 'success'), runJob(7, 31, 'install-lane', status, conclusion),
    runJob(7, 32, 'check', 'completed', 'success')];
  const areas = [...green, job(15, 'install-companies', 'completed', 'success')];
  assert.equal(decide([...areas, ...lane('in_progress', null)]).state, 'green');
  assert.equal(decide([...areas, ...lane('completed', 'failure')]).state, 'green');
  assert.equal(decide([...green, job(15, 'install-companies', 'completed', 'failure'), ...lane('completed', 'success')]).state, 'red');
  assert.equal(decide([...green, job(16, 'integration (7)', 'in_progress', null)]).state, 'open');
  assert.equal(decide([...green, job(17, 'specs', 'completed', 'success')]).state, 'green');
  assert.equal(decide([...green, job(17, 'specs', 'completed', 'failure')]).state, 'red');
  // The fast gate's smoke set and boot proof (#2800) are judged too.
  assert.equal(decide([...green, job(19, 'smoke', 'completed', 'failure')]).state, 'red');
  assert.equal(decide([...green, job(19, 'boot', 'completed', 'cancelled')]).state, 'cancelled');
  assert.equal(decide([...green, job(19, 'boot', 'completed', 'success')]).state, 'green');
  // A flaky repeat (#2545) the edit was not told of is not read: its body closes no such issue, so an older run on an older
  // body cannot veto the edit. One the edit left to the head (#4674) is: tests/flaky-repeat.test.mjs holds those cases.
  assert.equal(decide([...green, job(18, 'flaky-repeat', 'completed', 'failure')]).state, 'green');
  assert.equal(decide([...green, job(18, 'flaky-repeat', 'in_progress', null)]).state, 'green');
});

// #3536: the area specs stage is a judged job, so a failure of it on the head stays red after a title or body edit, as
// `specs` does, while a newer head's run of it is another commit's and never read here.
test('a failed area-specs job on the head stays red after an edit, and a green or skipped one does not hold it (#3536)', () => {
  assert.equal(decide([...green, job(18, 'area-specs', 'completed', 'failure')]).state, 'red');
  assert.deepEqual(errors(decide([...green, job(18, 'area-specs', 'completed', 'failure')])), ["The commit's newest area-specs result is failure, not a green suite; an edit alone cannot pass over it."]);
  // Each runner of the job is judged by its own name (#4182), and so is each of the repeated specs'.
  assert.equal(decide([...green, job(18, 'specs (1)', 'completed', 'success'), job(19, 'specs (2)', 'completed', 'failure')]).state, 'red');
  assert.equal(decide([...green, job(18, 'area-specs (1)', 'completed', 'success'), job(19, 'area-specs (2)', 'completed', 'failure')]).state, 'red');
  assert.equal(decide([...green, job(18, 'area-specs', 'completed', 'cancelled')]).state, 'cancelled');
  assert.equal(decide([...green, job(18, 'area-specs', 'in_progress', null)]).state, 'open');
  assert.equal(decide([...green, job(18, 'area-specs', 'completed', 'success')]).state, 'green');
  assert.equal(decide([...green, job(18, 'area-specs', 'completed', 'skipped')]).state, 'green');
  // A re-run of the job that turned green is the newest result and answers.
  assert.equal(decide([...green, job(18, 'area-specs', 'completed', 'failure'), job(19, 'area-specs', 'completed', 'success')]).state, 'green');
});

test('the command exits 0 on a green commit and 1 on a red or running one, naming it', () => {
  const ok = command(green);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /The commit's suites are green: fast, integration \(light\)/);
  const failed = command([...green, job(7, 'fast', 'completed', 'failure')]);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /newest fast result is failure, not a green suite/);
  const cancelled = command([...green, job(7, 'fast', 'completed', 'cancelled')]);
  assert.equal(cancelled.status, 1);
  assert.match(cancelled.stderr, /newest fast result is cancelled, rerun the code/);
  const running = command([job(7, 'fast', 'in_progress', null)]);
  assert.equal(running.status, 1);
  assert.match(running.stderr, /newest fast result is in_progress/);
  // The flaky tests `changes` left to the head's runs reach the command by their marks (#4674).
  const repeated = conclusion => command([...green, job(7, 'flaky-repeat (0a1b2c3d)', 'completed', conclusion)], { env: { FLAKY_ON_HEAD: '0a1b2c3d' } });
  assert.equal(repeated('success').status, 0);
  assert.equal(repeated('failure').status, 1);
  assert.match(repeated('failure').stderr, /newest flaky-repeat \(0a1b2c3d\) result is failure/);
});

test('the edit runs in its own job that reads this commit\'s check runs, and the required check only reads its answer', () => {
  const { check, 'edit-code-result': edit } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = edit.steps.find(s => s.run === 'node scripts/pr-edit-code-result.mjs');
  assert.ok(step, 'the edit-code-result job has the wait step');
  assert.equal(edit.if, "${{ !cancelled() && needs.changes.outputs.edit-only == 'true' }}");
  assert.deepEqual(edit.needs, ['changes']);
  assert.equal(edit.permissions.checks, 'read');
  assert.equal(step.env.HEAD_SHA, '${{ github.event.pull_request.head.sha }}');
  assert.equal(step.env.RUN_ID, '${{ github.run_id }}');
  assert.match(readFileSync('scripts/flaky-repeat.mjs', 'utf8'), /check-runs\?per_page=100&filter=all/, 'the read both scripts share');
  assert.match(readFileSync('scripts/pr-edit-code-result.mjs', 'utf8'), /actions\/runs\?head_sha=/, 'the head\'s cancelled workflow runs are read too');
  assert.equal(edit.permissions.actions, 'read');
  const wait = Number(step.env.EDIT_WAIT_SECONDS);
  assert.ok(Number.isInteger(wait) && wait > 0, 'the wait is bounded');
  assert.ok(wait < edit['timeout-minutes'] * 60, 'the wait fits inside the edit job\'s limit');
  // The required check waits for the edit job's answer but keeps its own short ceiling, for every push and the queue.
  assert.ok(check.needs.includes('edit-code-result'));
  assert.equal(check['timeout-minutes'], 30);
  assert.equal(check.permissions.checks, undefined, 'the required check reads no check runs itself');
  const gate = check.steps.find(s => s.if?.includes('needs.edit-code-result.result != \'success\''));
  assert.ok(gate, 'check fails when the edit job is not green');
  assert.match(gate.run, /exit 1/);
  assert.ok(check.steps.indexOf(gate) < check.steps.length - 1, 'the verdict stays the last step');
});

// #3540: an edit on a commit the pull request has moved past is not its to judge. A newer push cancelled that head's code
// run, and the newer head's own run judges the pull request; so the edit reads the head before it waits and on each
// poll, and ends green naming the newer head, never waiting on nor failing over the cancelled run.
const onlyCancelled = [job(2, 'fast', 'completed', 'cancelled'), job(100, 'check', 'completed', 'success')];
const heads = (...answers) => {
  let calls = 0;
  return { fetchHead: () => answers[Math.min(calls++, answers.length - 1)], calls: () => calls };
};

test('an edit whose commit is no longer the head ends at once, superseded, and reads no check run (#3540)', async () => {
  const { fetch, calls } = snapshots(onlyCancelled);
  const clockNow = clock();
  const { fetchHead } = heads('def4567890');
  const verdict = await waitFor(fetch, { runId: '99', headSha: 'abc', fetchHead, waitSeconds: 5400, everySeconds: 60, ...clockNow });
  assert.equal(verdict.state, 'superseded');
  assert.equal(verdict.by, 'def4567890');
  assert.equal(calls(), 0, 'no check run is read');
  assert.equal(clockNow.now(), 0, 'nothing is waited for');
  assert.deepEqual(report(verdict), [['log', "This edit's commit is superseded by def4567890: the pull request's head moved, so that head's own run judges it."]]);
});

test('a head that moves during the wait ends it at the next poll, superseded (#3540)', async () => {
  const { fetch, calls } = snapshots(onlyCancelled);
  const clockNow = clock();
  const { fetchHead } = heads('abc', 'abc', 'def4567890');
  const verdict = await waitFor(fetch, { runId: '99', headSha: 'abc', fetchHead, waitSeconds: 5400, everySeconds: 60, ...clockNow });
  assert.equal(verdict.state, 'superseded');
  assert.equal(verdict.by, 'def4567890');
  assert.equal(clockNow.now(), 120_000, 'two polls, not the whole bound');
  assert.equal(calls(), 2);
  assert.deepEqual(errors(verdict), []);
});

test('on an unchanged head a cancelled code run still fails at the bound with "rerun the code" (#3540)', async () => {
  const { fetch } = snapshots(onlyCancelled);
  const { fetchHead, calls } = heads('abc');
  const verdict = await waitFor(fetch, { runId: '99', headSha: 'abc', fetchHead, waitSeconds: 120, everySeconds: 60, ...clock() });
  assert.equal(verdict.state, 'red');
  assert.equal(calls(), 3, 'the head is read before the wait and on each poll');
  assert.match(errors(verdict)[0], /rerun the code/);
  // A head that could not be read moves nothing: the rules stay as before.
  const unread = await waitFor(fetch, { runId: '99', headSha: 'abc', fetchHead: () => '', waitSeconds: 0, ...clock() });
  assert.equal(unread.state, 'red');
});

test('the command passes a superseded edit, naming the newer head, and writes it for check (#3540)', () => {
  const moved = command(onlyCancelled, { head: 'def4567890' });
  assert.equal(moved.status, 0, moved.stderr);
  assert.match(moved.stdout, /superseded by def4567890/);
  assert.match(moved.output, /^superseded-by=def4567890$/m);
  const same = command(onlyCancelled);
  assert.equal(same.status, 1);
  assert.match(same.stderr, /rerun the code/);
  assert.equal(same.output, '');
});

test('the edit job reads the pull request\'s head and hands a newer one to check (#3540)', () => {
  const { 'edit-code-result': edit } = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs;
  const step = edit.steps.find(s => s.run === 'node scripts/pr-edit-code-result.mjs');
  assert.equal(step.env.PR_NUMBER, '${{ github.event.pull_request.number }}');
  assert.equal(edit.permissions['pull-requests'], 'read');
  assert.equal(edit.outputs['superseded-by'], `\${{ steps.${step.id}.outputs.superseded-by }}`);
});

// #3662: a manual `repeat` run (#2566) on the head tested chosen specs, not the head's code, so it is never the code
// result, however it ended. Run 50037367947 on #3658: its planner refused the list (`changes` failed), it was cancelled,
// and its cancelled `boot` and `smoke` were newer than the pull request run's green, so every later edit read red. Such a
// run is told apart by the name a run by hand gets (`ci.yml`'s `run-name`, REPEAT_BY_HAND); a pull request's own run is
// named after its title, which proves nothing (#3663's review).
test('a manual repeat run on the head is never the code result, whether it failed, was cancelled or passed', async () => {
  const repeatRun = [runJob(70, 700, 'changes', 'completed', 'failure'), runJob(70, 701, 'boot', 'completed', 'cancelled'),
    runJob(70, 702, 'smoke', 'completed', 'cancelled'), runJob(70, 703, 'database', 'completed', 'cancelled'), runJob(70, 704, 'check', 'completed', 'failure')];
  const named = [{ id: 70, conclusion: 'cancelled', display_title: REPEAT_BY_HAND, event: 'workflow_dispatch' }];
  assert.equal(judge([...green, ...repeatRun], '99', named).state, 'green', 'the pull request run answers');
  assert.equal(judge([...green, ...repeatRun], '99', [{ ...named[0], display_title: 'CI by hand' }]).state, 'red', 'an unnamed run by hand still tested code');
  assert.equal(judge([...green, ...repeatRun], '99', [{ ...named[0], event: 'pull_request' }]).state, 'red', 'a pull request titled like it still tested code');
  // A run by hand that ran the whole suite beside its repeat keeps that name: its ordinary jobs judge, its legs do not.
  const whole = [runJob(80, 800, 'changes', 'completed', 'success'), runJob(80, 801, 'database', 'completed', 'failure'),
    runJob(80, 802, 'repeat (1)', 'completed', 'success'), runJob(80, 803, 'check', 'completed', 'failure')];
  const wholeRun = [{ id: 80, conclusion: 'failure', display_title: 'CI, whole suite by hand', event: 'workflow_dispatch' }];
  assert.equal(judge([...green, ...whole], '99', wholeRun).state, 'red');
  assert.equal(judge([...green, ...whole.filter(check => check.name !== 'database')], '99', wholeRun).state, 'green', 'a failed repeat leg is no code result');
  // Alone on the head, it is no result at all: the edit waits for a code run, as on an empty commit.
  assert.equal(judge(repeatRun, '99', named).state, 'none');
  const { fetch } = snapshots([...green, ...repeatRun]);
  const verdict = await waitFor(fetch, { runId: '99', fetchRuns: () => named, ...clock() });
  assert.equal(verdict.state, 'green');
  // The workflow runs are read with their names, so the script knows a repeat run.
  assert.match(readFileSync('scripts/pr-edit-code-result.mjs', 'utf8'), /actions\/runs\?head_sha=[^\n]*display_title, event/);
});
