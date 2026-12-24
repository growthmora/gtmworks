// A step of the required `check` (.github/workflows/ci.yml, #2407): a title or body edited alone runs no suite, so its
// green must rest on the commit's code result, not hide it. Every check run on the commit is read (the checks API,
// filter=all); this run's own are left out, an edit run's suite jobs are skipped and count as nothing, and for every
// judged job the newest remaining result must be completed and successful, at least one of them. A failed or cancelled
// suite fails here, so a title can never turn a code failure green. A suite still queued or running is waited for, with
// a bound (#2443): GitHub judges a workflow's newest check suite on the commit, and the edit's suite is the newest, so
// its verdict is final and must not be red while the code run it raced is still working. A code run that has registered
// no judged job yet is waited for the same way (#2567); only a commit still empty at the bound has no finished result.
// A cancelled run is no code result while another run tested the head (#2866), an edit run a later edit cancelled
// included; a head whose only runs were cancelled is waited for the same way, and the bound reads "cancelled, rerun the code".
// A code run counts only once it has finished (#2648): `changes` passing registers the jobs that need it, and the image
// passing registers integration and the install areas, so the jobs visible so far can all be green while the run still
// owes one. The code run's own `check` needs every judged job, so it registering after them is the run's finish.
// The code run's own title and body steps are not evidence either way: re-reading them is what this edit does.
// A commit the pull request has moved past is not this edit's to judge (#3540): a newer push cancels that head's code
// run, and the newer head's own run judges the pull request. So the pull request's head is read before the first read
// of the checks and again on each poll, and an edit whose commit is no longer the head ends at once, green, naming the
// newer head; it never waits on, nor fails over, the code run that push cancelled. On the current head nothing changes.
// A manual `repeat` run (#2566) tested chosen specs, not the head's code, so it is no code result either, however it
// ended (#3662): it is known by its name, REPEAT_BY_HAND, on a run by hand. A run that also ran the whole suite keeps
// the whole suite's name, and is judged by its ordinary jobs; its `repeat (n)` legs are no judged job.
// The flaky tests this edit left to the head's runs (#4674, FLAKY_ON_HEAD: their marks, from scripts/flaky-repeat.mjs) are
// judged here too: each by the newest `flaky-repeat` result on the head that names it, waited for while it runs, so a failed
// repeat stays red after any number of edits. A repeat the edit was not given is not read: its body closes no such issue.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { resultOnHead } from './flaky-repeat.mjs';

// The name `ci.yml`'s `run-name` gives a manual run that repeats chosen browser tests (#3662).
export const REPEAT_BY_HAND = 'CI, repeat by hand';

// The jobs `check` judges (scripts/ci-verdict.mjs), by their names in ci.yml: the integration matrix's legs and the
// install proof's one job per area carry the matrix value. The jobs that only warm a cache or judge nothing are not here,
// nor the two install jobs that measure and that `check` does not need: `install-measure`, and `install-lane`, run only
// by hand (#3708), whose run of up to 300 minutes or failure would otherwise hold or redden an edit (#3709).
const judged = name => /^(changes|fast|database|smoke|boot|plugin-before|(sandbox-)?image|chat-open|cloud-verify|(area-)?specs( \([^)]*\))?|node( \([^)]*\))?|integration( \([^)]*\))?)$/.test(name)
  || (name.startsWith('install-') && name !== 'install-measure' && name !== 'install-lane');

// The run a check run belongs to, read from its link (`/runs/<id>/job/<id>`; a re-run attempt keeps the run's id).
const runOf = check => check.details_url?.match(/\/runs\/(\d+)\//)?.[1] ?? 'unlinked';

// The newest result of every job name: a check run's id grows with every run or attempt of the job, so the newest
// result answers, not the list's order.
const newest = checks => {
  const latest = new Map();
  for (const check of checks) if (!latest.has(check.name) || check.id > latest.get(check.name).id) latest.set(check.name, check);
  return latest;
};

/**
 * The check runs' answer for one snapshot of the commit: the newest result of every judged job, this run's own and a
 * skipped one left out. `green` when each is completed and successful, `red` when one ended any other way, and `open`
 * while one is still queued or running, so the code run has not decided yet. A snapshot with no judged result is `none`:
 * the code run may not have registered a job yet (`waitFor` waits on it).
 * `workflowRuns` are the head's workflow runs (`{ id, conclusion, display_title, event }`): one that ended cancelled is
 * cancelled whatever its jobs show, and a run by hand named REPEAT_BY_HAND tested chosen specs and no code (#3662); any
 * other event's run is named by GitHub after the pull request's title, which proves nothing.
 * The result is chosen from the runs that tested the code on that head (#2866). An edit run tested none — it runs
 * `edit-code-result` and its `fast` skips — so it is never read, finished or cancelled (#2881), and neither is a manual
 * repeat run, which tested chosen specs (#3662). A code run whose `check`
 * has not registered after its judged jobs is `open`, its green so far not yet its result (#2648). A code run whose newest result for a
 * job is cancelled, with no failure beside it, is left out while another code run exists; a snapshot holding such runs
 * alone is `cancelled`, waited for like `none`, and names the cancel at the bound: no code run has decided the head.
 * `flakyMarks` are the flaky tests the edit left to the head's runs (#4674): `repeats` holds the check runs that answer for
 * them, judged like a suite, and `unrepeated` the marks none answers for (a repeat cancelled since), which are waited for.
 */
export function judge(checks, runId, workflowRuns = [], flakyMarks = []) {
  const byRun = new Map();
  for (const check of checks) {
    if (runId && check.details_url?.includes(`/runs/${runId}/`)) continue;
    byRun.set(runOf(check), [...(byRun.get(runOf(check)) ?? []), check]);
  }
  // An edit's run tested no code (#2881): it registers `edit-code-result`, which a code run skips, or its `changes` passed
  // and its `fast` skipped, which `fast` does only on an edit or a cancel. A run an edit cancelled can leave its
  // `edit-code-result` skipped or unregistered, so `fast` tells it apart, whatever that job's state.
  // A manual repeat run tested the specs it was given (#3662): its verdict is theirs, not the head's code's, whether its
  // planner refused the list (`changes` failed), its legs (`repeat (n)`) failed, or it was cancelled.
  const repeatRun = new Set(workflowRuns.filter(run => run.event === 'workflow_dispatch' && run.display_title === REPEAT_BY_HAND)
    .map(run => String(run.id)));
  const testedNoCode = (run, id) => repeatRun.has(id)
    || run.some(check => check.name === 'edit-code-result' && check.conclusion !== 'skipped')
    || (newest(run).get('changes')?.conclusion === 'success'
      && run.some(check => check.name === 'fast') && run.every(check => check.name !== 'fast' || check.conclusion === 'skipped')
      // A judged job that ran beside the skipped `fast` means the run tested code and was cancelled as it started.
      && run.every(check => !judged(check.name) || check.name === 'changes' || check.conclusion === 'skipped'));
  const owesResult = check => judged(check.name) && check.conclusion !== 'skipped';
  // A code run is final once its own `check` registered after each of its judged results (#2648): `check` needs every
  // judged job and runs always, so it registers only when they have all finished, a re-run's included. A skipped job owes
  // no result and is left out: a skipped matrix registers beside `check` and can get the higher id (#4536).
  const isFinished = run => Math.max(...run.filter(check => check.name === 'check').map(check => check.id))
    > Math.max(...run.filter(owesResult).map(check => check.id));
  const runs = [...byRun].filter(([id, run]) => !testedNoCode(run, id))
    .map(([id, run]) => ({ id, finished: isFinished(run), jobs: newest(run.filter(owesResult)) }))
    .filter(run => run.jobs.size);
  const results = jobs => [...jobs.values()];
  // A run cancelled between two jobs leaves every job it registered green and the rest skipped, and its `check` still
  // registers (`always()`), so the workflow run's own conclusion names that cancel (#2648).
  const cancelledRun = new Set(workflowRuns.filter(run => run.conclusion === 'cancelled').map(run => String(run.id)));
  const isCancelled = ({ id, jobs }) => (cancelledRun.has(id) || results(jobs).some(check => check.conclusion === 'cancelled'))
    && !results(jobs).some(check => check.status === 'completed' && !['success', 'cancelled'].includes(check.conclusion));
  const code = runs.filter(run => !isCancelled(run));
  const latest = newest(code.flatMap(run => results(run.jobs)));
  // With no code run left, the cancel is named: each newest cancelled job, or the run itself when it was cancelled between jobs.
  const cancelledJobs = code.length ? [] : results(newest(runs.flatMap(run => results(run.jobs)))).filter(check => check.conclusion === 'cancelled');
  const cancelled = cancelledJobs.length || code.length ? cancelledJobs
    : runs.filter(run => cancelledRun.has(run.id)).map(run => ({ name: `run ${run.id}`, run: run.id }));
  const answers = flakyMarks.map(mark => resultOnHead(checks, mark, runId));
  const repeats = [...new Set(answers.filter(Boolean))];
  const unrepeated = flakyMarks.filter((_, index) => !answers[index]);
  const all = [...results(latest), ...repeats];
  const open = all.filter(check => check.status !== 'completed');
  const red = all.filter(check => check.status === 'completed' && check.conclusion !== 'success');
  // The code runs that still owe jobs: what they registered so far may all be green, but it is not their result yet.
  const unfinished = code.filter(run => !run.finished).map(run => ({ run: run.id, names: [...run.jobs.keys()].sort() }));
  const state = red.length ? 'red' : open.length || unfinished.length ? 'open'
    : latest.size ? (unrepeated.length ? 'open' : 'green') : cancelled.length ? 'cancelled' : 'none';
  return { state, latest, open, red, cancelled, unfinished, repeats, unrepeated };
}

/** What a verdict prints, as [stream, line] pairs: the job's log reads as the edit's reason. */
export function report(verdict, waitSeconds = 0) {
  if (verdict.state === 'superseded') {
    return [['log', `This edit's commit is superseded by ${verdict.by}: the pull request's head moved, so that head's own run judges it.`]];
  }
  if (verdict.state === 'green') return [['log', `The commit's suites are green: ${[...verdict.latest.keys(), ...verdict.repeats.map(check => check.name)].sort().join(', ')}.`]];
  // A failed flaky repeat is named even when no code run decided the head.
  const decided = verdict.latest.size || verdict.red.length;
  if (!decided && verdict.cancelled?.length) {
    const rest = 'rerun the code: no other run tested the head, so an edit alone has nothing to rest on.';
    return verdict.cancelled.map(check => ['error', check.run ? `The commit's code run ${check.run} was cancelled, ${rest}` : `The commit's newest ${check.name} result is cancelled, ${rest}`]);
  }
  if (!decided) return [['error', "The commit has no finished code result for an edit to rest on: its suites ran nowhere, or none has finished."]];
  const lines = [];
  if (verdict.waitedOut && (verdict.open.length || verdict.unfinished.length)) {
    const minutes = Math.round(waitSeconds / 60);
    lines.push(['error', `The edit waited its whole ${minutes} minute${minutes === 1 ? '' : 's'} for the commit's code run, which is still running.`]);
  }
  const result = check => check.status === 'completed' ? check.conclusion : check.status;
  for (const check of verdict.red) lines.push(['error', `The commit's newest ${check.name} result is ${result(check)}, not a green suite; an edit alone cannot pass over it.`]);
  if (verdict.waitedOut) {
    for (const { run, names } of verdict.unfinished) lines.push(['error', `The commit's code run ${run} had not finished its jobs when the wait ran out: it has registered ${names.join(', ')} so far.`]);
    if (verdict.unrepeated.length) lines.push(['error', `The run that repeated the flaky test(s) ${verdict.unrepeated.join(', ')} on this commit was cancelled: rerun its flaky-repeat job, then this one.`]);
  }
  return lines;
}

/**
 * The commit's verdict, holding while a suite is still running or has no judged result yet (#2567): the check runs are
 * read again every `everySeconds`, for at most `waitSeconds`, and a wait that runs out judges the result still running,
 * or the missing one, as red. A read that answers green at the bound passes on it; the bound stops waiting on a suite
 * that is still running or not yet there, never a verdict that arrived. The head's cancelled workflow runs are read
 * after its check runs, with their names, so a cancel or a repeat run is never missed for a run whose jobs were read. The pull request's head (`fetchHead`)
 * is read before the first read and after every pause: once it is not `headSha`, the verdict is `superseded` (#3540). `now`
 * and `sleep` are given so a test drives the clock instead of waiting.
 */
export async function waitFor(fetchChecks, { runId, headSha, flakyMarks = [], fetchHead = () => '', fetchRuns = () => [], waitSeconds = 0, everySeconds = 60, now = Date.now, sleep: pause = sleep } = {}) {
  // A bound or a poll that is not a number would keep the deadline from ever passing; judge at once instead.
  const wait = Number.isFinite(waitSeconds) && waitSeconds > 0 ? waitSeconds : 0;
  const every = Number.isFinite(everySeconds) && everySeconds > 0 ? everySeconds : 60;
  const deadline = now() + wait * 1000;
  const read = () => judge(fetchChecks(), runId, fetchRuns(), flakyMarks);
  // The pull request's head when it is no longer this commit, else null: a head that could not be read moves nothing,
  // so the edit keeps today's rules rather than passing on a guess (#3540).
  const movedTo = () => {
    const head = fetchHead();
    return head && headSha && head !== headSha ? head : null;
  };
  const supersededBy = by => ({ state: 'superseded', by, latest: new Map(), open: [], red: [], cancelled: [], unfinished: [], repeats: [], unrepeated: [] });
  let shown = null;
  for (;;) {
    // The head is read before each read of the checks: before the wait, and after every pause.
    const by = movedTo();
    if (by) return supersededBy(by);
    const verdict = read();
    if (!['open', 'none', 'cancelled'].includes(verdict.state)) return verdict;
    const running = verdict.open.map(check => check.name).sort().join(', ');
    const owing = verdict.unfinished.map(({ run }) => run).join(', ');
    const waitingOn = `${verdict.state} ${running} ${owing}`;
    if (waitingOn !== shown) {
      console.log(running ? `Waiting for the commit's code run: ${running} still running.`
        : owing ? `Waiting for the commit's code run: run ${owing} has not registered all its jobs yet.`
        : verdict.state === 'cancelled' ? "Waiting for the commit's code run: the only one on the head was cancelled."
          : verdict.state === 'open' ? `Waiting for a run on the commit to repeat the flaky test(s) ${verdict.unrepeated.join(', ')}: the one that did was cancelled.`
            : "Waiting for the commit's code run: no suite has registered yet.");
      shown = waitingOn;
    }
    if (now() >= deadline) return { ...verdict, state: 'red', red: verdict.open, waitedOut: true };
    await pause(Math.max(0, Math.min(every * 1000, deadline - now())));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // A read is cut at two minutes, so a stalled call cannot hold the job to its own ceiling without a verdict.
  const read = (path, jq, what) => {
    const run = spawnSync('gh', ['api', path, '--paginate', '--jq', jq], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    if (run.status !== 0) {
      console.error(`Reading the commit's ${what} failed: ${(run.stderr || run.error?.message || '').trim()}`);
      process.exit(1);
    }
    return run.stdout.split('\n').filter(Boolean).map(line => JSON.parse(line));
  };
  const readChecks = () => read(`repos/${process.env.REPO}/commits/${process.env.HEAD_SHA}/check-runs?per_page=100&filter=all`, '.check_runs[] | {id, name, status, conclusion, details_url}', 'check runs');
  const readRuns = () => read(`repos/${process.env.REPO}/actions/runs?head_sha=${process.env.HEAD_SHA}&per_page=100`, '.workflow_runs[] | {id, conclusion, display_title, event}', 'workflow runs');
  // The pull request's head (#3540). A read that fails proves no newer head, so it is named and the wait goes on as before.
  const readHead = () => {
    if (!process.env.PR_NUMBER) return '';
    const run = spawnSync('gh', ['api', `repos/${process.env.REPO}/pulls/${process.env.PR_NUMBER}`, '--jq', '.head.sha'], { encoding: 'utf8', timeout: 120_000 });
    if (run.status !== 0) console.error(`Reading the pull request's head failed: ${(run.stderr || run.error?.message || '').trim()}`);
    return run.status === 0 ? run.stdout.trim() : '';
  };
  const asked = Number(process.env.EDIT_WAIT_SECONDS ?? 0);
  const waitSeconds = Number.isFinite(asked) && asked > 0 ? asked : 0;
  const verdict = await waitFor(readChecks, { runId: process.env.RUN_ID, headSha: process.env.HEAD_SHA, flakyMarks: (process.env.FLAKY_ON_HEAD ?? '').split(' ').filter(Boolean), fetchHead: readHead, fetchRuns: readRuns, waitSeconds });
  for (const [stream, line] of report(verdict, waitSeconds)) console[stream](line);
  // `check` reads the newer head from here and judges nothing of this run's (scripts/ci-verdict.mjs superseded).
  if (verdict.state === 'superseded' && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `superseded-by=${verdict.by}\n`);
  process.exitCode = verdict.state === 'green' || verdict.state === 'superseded' ? 0 : 1;
}
