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
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// The jobs `check` judges (scripts/ci-verdict.mjs), by their names in ci.yml: the integration matrix's legs and the
// install proof's one job per area carry the matrix value. The jobs that only warm a cache or judge nothing are not here.
const judged = name => /^(changes|fast|database|smoke|boot|image|chat-open|cloud-verify|specs|integration( \([^)]*\))?)$/.test(name)
  || (name.startsWith('install-') && name !== 'install-measure');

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
 * The result is chosen from the runs that tested the code on that head (#2866). An edit run tested none — it runs
 * `edit-code-result` and its `fast` skips — so it is never read, finished or cancelled (#2881). A code run whose `check`
 * has not registered after its judged jobs is `open`, its green so far not yet its result (#2648). A code run whose newest result for a
 * job is cancelled, with no failure beside it, is left out while another code run exists; a snapshot holding such runs
 * alone is `cancelled`, waited for like `none`, and names the cancel at the bound: no code run has decided the head.
 */
export function judge(checks, runId) {
  const byRun = new Map();
  for (const check of checks) {
    if (runId && check.details_url?.includes(`/runs/${runId}/`)) continue;
    byRun.set(runOf(check), [...(byRun.get(runOf(check)) ?? []), check]);
  }
  // An edit's run tested no code (#2881): it registers `edit-code-result`, which a code run skips, or its `changes` passed
  // and its `fast` skipped, which `fast` does only on an edit or a cancel. A run an edit cancelled can leave its
  // `edit-code-result` skipped or unregistered, so `fast` tells it apart, whatever that job's state.
  const testedNoCode = run => run.some(check => check.name === 'edit-code-result' && check.conclusion !== 'skipped')
    || (newest(run).get('changes')?.conclusion === 'success'
      && run.some(check => check.name === 'fast') && run.every(check => check.name !== 'fast' || check.conclusion === 'skipped'));
  // A code run is final once its own `check` registered after each of its judged results (#2648): `check` needs every
  // judged job and runs always, so it registers only when they have all finished, a re-run's included.
  const isFinished = run => Math.max(...run.filter(check => check.name === 'check').map(check => check.id))
    > Math.max(...run.filter(check => judged(check.name)).map(check => check.id));
  const runs = [...byRun].filter(([, run]) => !testedNoCode(run))
    .map(([id, run]) => ({ id, finished: isFinished(run), jobs: newest(run.filter(check => judged(check.name) && check.conclusion !== 'skipped')) }))
    .filter(run => run.jobs.size);
  const results = jobs => [...jobs.values()];
  const isCancelled = ({ jobs }) => results(jobs).some(check => check.conclusion === 'cancelled')
    && !results(jobs).some(check => check.status === 'completed' && !['success', 'cancelled'].includes(check.conclusion));
  const code = runs.filter(run => !isCancelled(run));
  const latest = newest(code.flatMap(run => results(run.jobs)));
  const cancelled = code.length ? [] : results(newest(runs.flatMap(run => results(run.jobs)))).filter(check => check.conclusion === 'cancelled');
  const open = results(latest).filter(check => check.status !== 'completed');
  const red = results(latest).filter(check => check.status === 'completed' && check.conclusion !== 'success');
  // The code runs that still owe jobs: what they registered so far may all be green, but it is not their result yet.
  const unfinished = code.filter(run => !run.finished).map(run => ({ run: run.id, names: [...run.jobs.keys()].sort() }));
  const state = red.length ? 'red' : open.length || unfinished.length ? 'open' : latest.size ? 'green' : cancelled.length ? 'cancelled' : 'none';
  return { state, latest, open, red, cancelled, unfinished };
}

/** What a verdict prints, as [stream, line] pairs: the job's log reads as the edit's reason. */
export function report(verdict, waitSeconds = 0) {
  if (verdict.state === 'green') return [['log', `The commit's suites are green: ${[...verdict.latest.keys()].sort().join(', ')}.`]];
  if (!verdict.latest.size && verdict.cancelled?.length) {
    return verdict.cancelled.map(check => ['error', `The commit's newest ${check.name} result is cancelled, rerun the code: no other run tested the head, so an edit alone has nothing to rest on.`]);
  }
  if (!verdict.latest.size) return [['error', "The commit has no finished code result for an edit to rest on: its suites ran nowhere, or none has finished."]];
  const lines = [];
  if (verdict.waitedOut && (verdict.open.length || verdict.unfinished.length)) {
    const minutes = Math.round(waitSeconds / 60);
    lines.push(['error', `The edit waited its whole ${minutes} minute${minutes === 1 ? '' : 's'} for the commit's code run, which is still running.`]);
  }
  const result = check => check.status === 'completed' ? check.conclusion : check.status;
  for (const check of verdict.red) lines.push(['error', `The commit's newest ${check.name} result is ${result(check)}, not a green suite; an edit alone cannot pass over it.`]);
  if (verdict.waitedOut) {
    for (const { run, names } of verdict.unfinished) lines.push(['error', `The commit's code run ${run} had not finished its jobs when the wait ran out: it has registered ${names.join(', ')} so far.`]);
  }
  return lines;
}

/**
 * The commit's verdict, holding while a suite is still running or has no judged result yet (#2567): the check runs are
 * read again every `everySeconds`, for at most `waitSeconds`, and a wait that runs out judges the result still running,
 * or the missing one, as red. A read that answers green at the bound passes on it; the bound stops waiting on a suite
 * that is still running or not yet there, never a verdict that arrived. `now`
 * and `sleep` are given so a test drives the clock instead of waiting.
 */
export async function waitFor(fetchChecks, { runId, waitSeconds = 0, everySeconds = 60, now = Date.now, sleep: pause = sleep } = {}) {
  // A bound or a poll that is not a number would keep the deadline from ever passing; judge at once instead.
  const wait = Number.isFinite(waitSeconds) && waitSeconds > 0 ? waitSeconds : 0;
  const every = Number.isFinite(everySeconds) && everySeconds > 0 ? everySeconds : 60;
  const deadline = now() + wait * 1000;
  let verdict = judge(fetchChecks(), runId);
  let shown = null;
  while (verdict.state === 'open' || verdict.state === 'none' || verdict.state === 'cancelled') {
    const running = verdict.open.map(check => check.name).sort().join(', ');
    const owing = verdict.unfinished.map(({ run }) => run).join(', ');
    const waitingOn = `${verdict.state} ${running} ${owing}`;
    if (waitingOn !== shown) {
      console.log(running ? `Waiting for the commit's code run: ${running} still running.`
        : owing ? `Waiting for the commit's code run: run ${owing} has not registered all its jobs yet.`
        : verdict.state === 'cancelled' ? "Waiting for the commit's code run: the only one on the head was cancelled."
          : "Waiting for the commit's code run: no suite has registered yet.");
      shown = waitingOn;
    }
    if (now() >= deadline) return { ...verdict, state: 'red', red: verdict.open, waitedOut: true };
    await pause(Math.max(0, Math.min(every * 1000, deadline - now())));
    verdict = judge(fetchChecks(), runId);
  }
  return verdict;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const readChecks = () => {
    // A read is cut at two minutes, so a stalled call cannot hold the job to its own ceiling without a verdict.
    const run = spawnSync('gh', ['api', `repos/${process.env.REPO}/commits/${process.env.HEAD_SHA}/check-runs?per_page=100&filter=all`, '--paginate', '--jq', '.check_runs[] | {id, name, status, conclusion, details_url}'], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    if (run.status !== 0) {
      console.error(`Reading the commit's check runs failed: ${(run.stderr || run.error?.message || '').trim()}`);
      process.exit(1);
    }
    return run.stdout.split('\n').filter(Boolean).map(line => JSON.parse(line));
  };
  const asked = Number(process.env.EDIT_WAIT_SECONDS ?? 0);
  const waitSeconds = Number.isFinite(asked) && asked > 0 ? asked : 0;
  const verdict = await waitFor(readChecks, { runId: process.env.RUN_ID, waitSeconds });
  for (const [stream, line] of report(verdict, waitSeconds)) console[stream](line);
  process.exitCode = verdict.state === 'green' ? 0 : 1;
}
