// A step of the required `check` (.github/workflows/ci.yml, #2407): a title or body edited alone runs no suite, so its
// green must rest on the commit's code result, not hide it. Every check run on the commit is read (the checks API,
// filter=all); this run's own are left out, an edit run's suite jobs are skipped and count as nothing, and for every
// judged job the newest remaining result must be completed and successful, at least one of them. A failed or cancelled
// suite fails here, so a title can never turn a code failure green. A suite still queued or running is waited for, with
// a bound (#2443): GitHub judges a workflow's newest check suite on the commit, and the edit's suite is the newest, so
// its verdict is final and must not be red while the code run it raced is still working. A code run that has registered
// no judged job yet is waited for the same way (#2567); only a commit still empty at the bound has no finished result.
// The code run's own title and body steps are not evidence either way: re-reading them is what this edit does.
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

// The jobs `check` judges (scripts/ci-verdict.mjs), by their names in ci.yml: the integration matrix's legs and the
// install proof's one job per area carry the matrix value. The jobs that only warm a cache or judge nothing are not here.
const judged = name => /^(changes|fast|database|image|chat-open|cloud-verify|specs|flaky-repeat|integration( \([^)]*\))?)$/.test(name)
  || (name.startsWith('install-') && name !== 'install-measure');

/**
 * The check runs' answer for one snapshot of the commit: the newest result of every judged job, this run's own and a
 * skipped one left out. `green` when each is completed and successful, `red` when one ended any other way, and `open` while one is still queued or running, so the code run has not decided yet. A
 * snapshot with no judged result is `none`: the code run may not have registered a job yet (`waitFor` waits on it).
 */
export function judge(checks, runId) {
  const latest = new Map();
  for (const check of checks) {
    if (!judged(check.name) || check.conclusion === 'skipped') continue;
    if (runId && check.details_url?.includes(`/runs/${runId}/`)) continue;
    // A check run's id grows with every run or attempt of the job, so the newest result answers, not the list's order.
    if (!latest.has(check.name) || check.id > latest.get(check.name).id) latest.set(check.name, check);
  }
  const open = [...latest.values()].filter(check => check.status !== 'completed');
  const red = [...latest.values()].filter(check => check.status === 'completed' && check.conclusion !== 'success');
  const state = red.length ? 'red' : open.length ? 'open' : latest.size ? 'green' : 'none';
  return { state, latest, open, red };
}

/** What a verdict prints, as [stream, line] pairs: the job's log reads as the edit's reason. */
export function report(verdict, waitSeconds = 0) {
  if (verdict.state === 'green') return [['log', `The commit's suites are green: ${[...verdict.latest.keys()].sort().join(', ')}.`]];
  if (!verdict.latest.size) return [['error', "The commit has no finished code result for an edit to rest on: its suites ran nowhere, or none has finished."]];
  const lines = [];
  if (verdict.waitedOut && verdict.open.length) {
    const minutes = Math.round(waitSeconds / 60);
    lines.push(['error', `The edit waited its whole ${minutes} minute${minutes === 1 ? '' : 's'} for the commit's code run, which is still running.`]);
  }
  const result = check => check.status === 'completed' ? check.conclusion : check.status;
  for (const check of verdict.red) lines.push(['error', `The commit's newest ${check.name} result is ${result(check)}, not a green suite; an edit alone cannot pass over it.`]);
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
  while (verdict.state === 'open' || verdict.state === 'none') {
    const waitingOn = verdict.open.map(check => check.name).sort().join(', ');
    if (waitingOn !== shown) {
      console.log(waitingOn ? `Waiting for the commit's code run: ${waitingOn} still running.` : "Waiting for the commit's code run: no suite has registered yet.");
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
