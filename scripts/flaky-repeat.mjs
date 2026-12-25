// A pull request that closes a `flaky` issue repeats that issue's tests 50 times, with no retry, before it can merge
// (#2545). Why 50, why not `specs`, and the edit rule: docs/testing.md "Recording an unstable test". A test is named by the
// issue: its title without `Flaky browser test: `, and every line of the body's `## Also records` list (#2544), each
// `<file> › <describe …> › <name>`.
//
//   node scripts/flaky-repeat.mjs plan
//       reads PR_BODY, EVENT_NAME and REPO; reads each issue the body closes once, through `gh api`; writes
//       `flaky-repeat=true|false` and `flaky-runners=<json>` (the job's matrix: the runners that share the repeats, #5097)
//       to GITHUB_OUTPUT. A title or body edited alone (EVENT_ACTION, BASE_FROM) also reads what the runs on HEAD_SHA say
//       of each test (#4674), leaves out the ones they passed, failed or are repeating, and writes those as `flaky-on-head`
//   node scripts/flaky-repeat.mjs run <tests.json>
//       repeats each test of one runner its `each` times (ci.sh flaky-repeat, with the lanes up): says how many repeats ran
//       and how many failed; exits 1 when one failed
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { testSeconds } from './browser-shards.mjs';
import { specJobSlowdown } from './ci-areas.mjs';
import { alsoRecordItems } from './flaky-record.mjs';

/** The repeats of each test (the reasoning is in docs/testing.md). */
export const REPEATS = 50;
/** The browser test lanes of a runner (the job's GTMWORKS_TEST_LANES): each repeat takes the first free one. */
export const LANES = 4;
/** The seconds one runner is planned to (#5097), its start included: job 159239447006 spent 5.4 minutes on the checkout,
 * the lanes and the build before its first test, and 24 seconds listing each test and starting its servers. */
export const RUNNER_SECONDS = 15 * 60;
const START_SECONDS = 5.4 * 60;
const TEST_START_SECONDS = 25;
/** GitHub's limit on the jobs of one matrix. */
const MAX_RUNNERS = 256;

const PREFIX = 'Flaky browser test: ';
const SEPARATOR = ' › ';
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The issue numbers a pull request body closes, as GitHub reads it: a keyword (close, fix, resolve, each in its three
 * forms, case apart, with an optional colon) and then one reference, `#n`, `owner/repo#n` or an issue's link. A second
 * reference needs its own keyword. A keyword in a code block, a code span or an HTML comment closes nothing. With a
 * `repo`, a reference to another repository closes nothing here. Sorted, once each. */
export function closedIssues(body, { repo } = {}) {
  const text = String(body ?? '')
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|(?![\s\S]))/gm, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/(`+)[^`]([\s\S]*?[^`])?\1(?!`)/g, '');
  const numbers = new Set();
  const reference = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?[ \t]+(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)#|#)(\d+)\b/gi;
  for (const match of text.matchAll(reference)) {
    const other = match[1] ?? match[2];
    if (other && repo && other.toLowerCase() !== repo.toLowerCase()) continue;
    numbers.add(Number(match[3]));
  }
  return [...numbers].sort((a, b) => a - b);
}

/** A test's title as an issue holds it, as the file and the grep Playwright is given, or null when it names no test. The
 * grep is matched against the project, the file and every describe title and the test's title, joined by spaces, so it
 * starts at a space and ends where the title ends, with its regex characters escaped. A title GitHub cut at 256 characters
 * ends in `…` and is matched by its leading part. The title is exact as written, so a test whose own title ends in `(#n)`
 * is found; a line of an "## Also records" list (`merged`) also ends in the merged-in issue's `(#n)`, so the grep takes
 * the line with and without it. */
export function testOf(line, { merged = false } = {}) {
  let text = String(line ?? '').trim();
  if (text.startsWith(PREFIX)) text = text.slice(PREFIX.length);
  // A cut title that moved to a list carries the merge marker after its ellipsis: the cut is read without it.
  const truncated = merged ? text.replace(/\s+\(#\d+\)$/, '') : text;
  const cut = truncated.endsWith('…');
  if (cut) text = truncated.slice(0, -1).trimEnd().replace(/ ›$/, '');
  const [file, ...path] = text.split(SEPARATOR);
  if (!/^[\w./@-]+\.spec\.ts$/.test(file) || path.length === 0 || !path.join('')) return null;
  const names = [path.join(' ')];
  const marker = /\s+\(#\d+\)$/;
  if (merged && !cut && marker.test(names[0])) names.push(names[0].replace(marker, ''));
  const matched = names.map(escapeRegex).join('|');
  return {
    title: merged ? text.replace(marker, '') : text,
    file,
    fileFilter: `(?:^|/)${escapeRegex(file)}$`,
    grep: `(?:^|\\s)${names.length > 1 ? `(?:${matched})` : matched}${cut ? '' : '$'}`,
    cut,
  };
}

const labelNames = labels => (labels ?? []).map(label => (typeof label === 'string' ? label : label?.name));
/** An issue (a pull request's number is none) that carries the `flaky` label. */
const isFlaky = issue => !issue.pull_request && labelNames(issue.labels).includes('flaky');

/** The tests a pull request body asks to repeat, from the issues it closes (each as read: number, title, labels, body):
 * for each one labelled `flaky`, the test its title names and every line of its body's `## Also records` list, once each.
 * `unread` lists an issue whose title names no test, for the run to say so; an issue with no flaky label has none. */
export function testsToRepeat(body, issues, options) {
  const closed = new Set(closedIssues(body, options));
  const tests = [];
  const unread = [];
  const seen = new Set();
  for (const issue of [...issues].sort((a, b) => a.number - b.number)) {
    if (!closed.has(issue.number) || !isFlaky(issue)) continue;
    const own = testOf(issue.title);
    if (!own) unread.push({ issue: issue.number, title: issue.title });
    for (const found of [own, ...alsoRecordItems(issue.body).map(line => testOf(line, { merged: true }))]) {
      if (!found) continue;
      const key = identity(found);
      if (seen.has(key)) continue;
      seen.add(key);
      tests.push({ issue: issue.number, ...found });
    }
  }
  return { tests, unread };
}

/** The issues whose tests this event's pull request must have repeated: what its body closes, on every event of the pull
 * request (opened, pushed to, reopened or edited), so a closing line added after a run gets its verdict and no earlier
 * edit's cancelled run can leave it without one. Only a pull request has a body: the queue, main and a manual run repeat
 * nothing here. */
export function issuesToRead({ event, body }) {
  return event === 'pull_request' ? closedIssues(body) : [];
}

// One title and kind is one test: a cut title shows the text of the exact title it starts, and both must run.
const identity = test => `${test.title}\n${test.cut}`;

/** A test's mark: eight hex digits of its title. A `flaky-repeat` runner's name carries its place among the run's runners
 * and the mark of each test it repeats (`flaky-repeat 2/5 (1a2b3c4d 5e6f7a8b)`), so the commit's check runs alone say
 * which tests a run repeated, and whether all of its runners answered (#4674, #5097). */
export const markOf = test => createHash('sha256').update(identity(test)).digest('hex').slice(0, 8);

/** The seconds one repeat of a test is planned to: its measured time (tests/browser-shard-times.json) at the pace of a job
 * that repeats specs. The title of a test GitHub cut names every test it starts. */
const repeatSeconds = (test, times) => testSeconds(test.file.replace(/^.*\//, ''),
  title => (test.cut ? title.startsWith(test.title.split(SEPARATOR).at(-1)) : test.title.endsWith(`${SEPARATOR}${title}`)), times) * specJobSlowdown;

/** The seconds a runner is planned to spend on its tests, one after the other, its start included. */
export const runnerSeconds = (tests, times) => tests.reduce(
  (sum, test) => sum + TEST_START_SECONDS + Math.ceil(test.each / LANES) * repeatSeconds(test, times), START_SECONDS);

/** The runners that share the repeats of these tests (#5097), the job's matrix: `[{ shard, name, tests }]`, each test with
 * the repeats the runner gives it (`each`), REPEATS over all of them. The slowest test goes first, to the runners with
 * room for a pass of it (one repeat on every lane), then to new ones, so each is planned within RUNNER_SECONDS; a test one
 * pass of which is longer takes a runner for each pass, as a repeat is not split. */
export function planRunners(tests, times) {
  const runners = [];
  const slowest = tests.map(test => ({ test, seconds: repeatSeconds(test, times) })).sort((a, b) => b.seconds - a.seconds);
  for (const { test, seconds } of slowest) {
    let left = REPEATS;
    const give = (runner, passes) => {
      if (passes < 1 || left === 0) return;
      const each = Math.min(left, passes * LANES);
      runner.push({ ...test, each });
      left -= each;
    };
    const passesIn = runner => Math.floor((RUNNER_SECONDS - runnerSeconds(runner, times) - TEST_START_SECONDS) / seconds);
    for (const runner of runners) give(runner, passesIn(runner));
    while (left > 0) {
      const runner = [];
      give(runner, Math.max(1, passesIn(runner)));
      runners.push(runner);
    }
  }
  if (runners.length > MAX_RUNNERS) throw new Error(`the flaky tests this pull request closes need ${runners.length} runners, past GitHub's ${MAX_RUNNERS} jobs a matrix: close fewer of their issues in one pull request`);
  return runners.map((runner, index) => ({ shard: index + 1, name: `${index + 1}/${runners.length} (${runner.map(markOf).join(' ')})`, tests: runner }));
}

const isRepeat = check => check.name.startsWith('flaky-repeat');
/** Whether a check run is a job of this workflow run, read from its link. */
export const inRun = (check, run) => Boolean(run) && Boolean(check.details_url?.includes(`/runs/${run}/`));
/** The run a check run belongs to, read from its link (`/runs/<id>/job/<id>`; a re-run attempt keeps the run's id). */
export const runOf = check => check.details_url?.match(/\/runs\/(\d+)\//)?.[1] ?? 'unlinked';

const newestOf = checks => checks.reduce((newest, check) => (!newest || check.id > newest.id ? check : newest), null);
const runnerOf = check => check.name.match(/^flaky-repeat (\d+)\/(\d+)\b/);
/** Whether every runner of a run's repeat is among its `flaky-repeat` check runs; a job with no number is the only one. */
const allRunners = repeats => repeats.length > 0
  && new Set(repeats.map(check => runnerOf(check)?.[1])).size >= Number(runnerOf(repeats[0])?.[2] ?? 1);

/** What one run's `flaky-repeat` check runs say of a test, or null when they do not prove it either way: a failed runner of
 * it answers at once, then one still running, then the newest pass once every runner of it has passed. Each runner is read
 * by its newest attempt that was not cancelled, and only the newest plan's runners count: "Re-run all jobs" reads the issues
 * again and may share the repeats between more runners or fewer. A name that was cut short may have named any test: its
 * failure answers for each, and it holds back a pass until it has passed too, so a cut name never hides a failure. */
function answerOf(repeats, mark) {
  const namesMark = check => check.name.match(/\b[0-9a-f]{8}\b/g)?.includes(mark);
  const nameCutShort = check => !check.name.endsWith(')');
  const total = check => runnerOf(check)?.[2];
  const latest = repeats.filter(check => total(check) === total(newestOf(repeats)));
  const runners = [...Map.groupBy(latest, check => runnerOf(check)?.[1]).values()]
    .map(attempts => newestOf(attempts.filter(check => check.conclusion !== 'cancelled')) ?? newestOf(attempts))
    .filter(check => namesMark(check) || nameCutShort(check));
  const failed = newestOf(runners.filter(check => check.conclusion && !['success', 'cancelled'].includes(check.conclusion)));
  if (failed) return failed;
  if (!runners.some(namesMark) || runners.some(check => check.conclusion === 'cancelled') || !allRunners(latest)) return null;
  return newestOf(runners.filter(check => !check.conclusion)) ?? newestOf(runners);
}

/** What the head's other runs say of the test with this mark: the `flaky-repeat` check run that answers for it in the
 * newest run that has an answer, finished or still running, or null. A skipped or cancelled runner repeated nothing to the
 * end, so a run with one of the test's runners cancelled and none failed says nothing, nor does a job with no tests in its
 * name yet. */
export function resultOnHead(checks, mark, runId) {
  const repeats = checks.filter(check => isRepeat(check) && check.name.includes('(') && !inRun(check, runId) && check.conclusion !== 'skipped');
  return newestOf([...Map.groupBy(repeats, runOf).values()].map(run => answerOf(run, mark)).filter(Boolean));
}

/** Which of an edit's tests to repeat, and which the head's runs answer for (#4674): passed, failed or being repeated
 * there. An edit often lands seconds after the push it follows, while that push's code run has not registered its
 * `flaky-repeat` job, not even as skipped, and so has not said what it repeats: it is waited for, bounded. When the bound
 * runs out the edit repeats the tests nothing answers for itself, so none passes unproven. It is waited for with an older
 * answer at hand too: a pull request reopened or retargeted after a failed repeat repeats the tests again. `fetchRuns` gives the head's CI runs of a pull
 * request (`{ id, status }`), read before the check runs so a run that ends in between is never missed. */
export async function splitOnHead(tests, { runId, fetchChecks, fetchRuns, waitSeconds = 900, everySeconds = 30, now = Date.now, sleep: pause = sleep }) {
  const deadline = now() + waitSeconds * 1000;
  for (;;) {
    const running = fetchRuns().filter(run => String(run.id) !== String(runId) && run.status !== 'completed');
    const checks = fetchChecks();
    const onHead = tests.filter(item => resultOnHead(checks, markOf(item), runId));
    const repeat = tests.filter(item => !onHead.includes(item));
    const silent = running.filter(run => !allRunners(checks.filter(check => isRepeat(check) && inRun(check, run.id))));
    if (silent.length === 0 || now() >= deadline) return { repeat, onHead };
    console.log(`Waiting for run ${silent.map(run => run.id).join(', ')} on the same head to say which flaky tests it repeats.`);
    await pause(Math.max(0, Math.min(everySeconds * 1000, deadline - now())));
  }
}

/** Every test entry of a Playwright JSON report: one per repeat, per project. */
function* testsOf(report) {
  const walk = function* (suite) {
    for (const spec of suite?.specs ?? []) yield* spec.tests ?? [];
    for (const child of suite?.suites ?? []) yield* walk(child);
  };
  for (const suite of report?.suites ?? []) yield* walk(suite);
}

/** How many repeats ran and how many failed in one Playwright JSON report. A repeat is one test entry of a spec; one that
 * passed only on a retry is flaky and counts as failed (the stage allows no retry), and a skipped one ran nothing. */
export function repeatCounts(report) {
  const counts = { ran: 0, failed: 0 };
  for (const test of testsOf(report)) {
    if (test.status === 'skipped' || (test.results ?? []).length === 0) continue;
    counts.ran += 1;
    if (test.status !== 'expected') counts.failed += 1;
  }
  return counts;
}

/** How many tests of a `--list` report: each project a test is in counts. */
export const listedCount = report => [...testsOf(report)].length;

const output = (name, value) => {
  console.log(`${name}=${value}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
};

function readIssue(repo, number) {
  const read = spawnSync('gh', ['api', `repos/${repo}/issues/${number}`, '--jq', '{number, title, body, labels: [.labels[].name], pull_request: (.pull_request // null)}'], { encoding: 'utf8', timeout: 120_000 });
  // A number that is no issue here closes nothing on GitHub either; any other failure fails the read, never passes it.
  if (read.status !== 0 && /HTTP 404/.test(read.stderr)) return null;
  if (read.status !== 0) throw new Error(`reading #${number} failed: ${(read.stderr || read.error?.message || '').trim()}`);
  return JSON.parse(read.stdout);
}

/** Every line `gh api` answers for a list, read page by page, as objects. A read is cut at two minutes, so a stalled call
 * cannot hold a job to its own ceiling without a verdict. */
export function readLines(path, jq) {
  const read = spawnSync('gh', ['api', path, '--paginate', '--jq', jq], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  if (read.status !== 0) throw new Error(`reading ${path} failed: ${(read.stderr || read.error?.message || '').trim()}`);
  return read.stdout.split('\n').filter(Boolean).map(line => JSON.parse(line));
}

/** Every check run on a commit, each job's older attempts included. */
export const readChecks = (repo, sha) => readLines(`repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=all`, '.check_runs[] | {id, name, status, conclusion, details_url}');

async function plan(env) {
  const repo = env.REPO;
  const numbers = issuesToRead({ event: env.EVENT_NAME, body: env.PR_BODY });
  const issues = numbers.map(number => readIssue(repo, number)).filter(Boolean);
  const { tests, unread } = testsToRepeat(env.PR_BODY, issues, { repo });
  for (const issue of issues.filter(isFlaky)) {
    console.log(`#${issue.number} is labelled flaky: ${tests.filter(item => item.issue === issue.number).length} test(s) to repeat ${REPEATS} times.`);
  }
  for (const { issue, title } of unread) console.log(`::warning::#${issue} is labelled flaky but its title names no test (${title}); only its "## Also records" list is repeated.`);
  // A title or body edited alone changes no code (#2407), so what the head's runs say of a test stands (#4674). A new base
  // branch moves the diff, so that edit repeats every test, as a push does.
  const edit = env.EVENT_ACTION === 'edited' && !env.BASE_FROM;
  const { repeat, onHead } = edit && tests.length > 0 ? await splitOnHead(tests, {
    runId: env.RUN_ID,
    // A read that fails fails the plan: a test the head failed is never repeated in its place.
    fetchChecks: () => readChecks(repo, env.HEAD_SHA),
    fetchRuns: () => readLines(`repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&head_sha=${env.HEAD_SHA}&per_page=100`, '.workflow_runs[] | {id, status}'),
  }) : { repeat: tests, onHead: [] };
  for (const item of onHead) console.log(`#${item.issue}: ${item.title}: a run on this head answers for it, so this edit does not repeat it.`);
  if (repeat.length === 0) console.log('This run repeats no flaky test.');
  const runners = planRunners(repeat);
  for (const { name, tests: shared } of runners) console.log(`Runner ${name}, about ${Math.ceil(runnerSeconds(shared) / 60)} minutes: ${shared.map(item => `${item.each} × ${item.title}`).join('; ')}`);
  output('flaky-repeat', repeat.length > 0 ? 'true' : 'false');
  output('flaky-runners', JSON.stringify(runners));
  output('flaky-on-head', onHead.map(markOf).join(' '));
}

function run(file, env) {
  const tests = JSON.parse(readFileSync(file, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'flaky-repeat-'));
  const playwright = (args, extra = {}) => spawnSync('npx', ['playwright', 'test', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...extra });
  const lines = [];
  let failed = 0;
  let unlisted = 0;
  tests.forEach((item, index) => {
    const { each = REPEATS } = item;
    const filters = [item.fileFilter, '--grep', item.grep];
    // A title no test has any more lists nothing and exits 1 unless told a list may be empty: that is a warning here, while
    // a spec that fails to load still fails the listing.
    const listed = playwright([...filters, '--list', '--pass-with-no-tests', '--reporter=json']);
    const count = listed.status === 0 ? listedCount(JSON.parse(listed.stdout || '{}')) : -1;
    if (count === 0) {
      console.log(`::warning::#${item.issue}: no test is titled "${item.title}" any more, so there is nothing of it to repeat.`);
      lines.push(`| #${item.issue} | ${item.title} | no such test | 0 | 0 |`);
      return;
    }
    if (count < 0) {
      console.log(`::error::#${item.issue}: Playwright could not list "${item.title}": ${(listed.stderr || '').trim().split('\n')[0]}`);
      lines.push(`| #${item.issue} | ${item.title} | could not be listed | 0 | 0 |`);
      unlisted += 1;
      return;
    }
    const json = join(dir, `${index}.json`);
    console.log(`::group::#${item.issue}: ${item.title} (${count} test${count === 1 ? '' : 's'} × ${each} repeats)`);
    const result = spawnSync('npx', ['playwright', 'test', ...filters, `--repeat-each=${each}`, '--retries=0'], {
      stdio: 'inherit',
      env: { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: json, PLAYWRIGHT_HTML_REPORT: join('playwright-report', `html-${index + 1}`) },
    });
    console.log('::endgroup::');
    let counts = { ran: 0, failed: 0 };
    try { counts = repeatCounts(JSON.parse(readFileSync(json, 'utf8'))); } catch { /* no report: the run broke before a test ran */ }
    const wanted = count * each;
    // A repeat that did not run (a worker that died, a run cut off) is no pass; Playwright's own exit status counts too.
    const unrun = Math.max(0, wanted - counts.ran);
    const red = counts.failed + unrun > 0 || result.status !== 0;
    console.log(`#${item.issue}: ${item.title}: ${counts.ran} of ${wanted} repeats ran, ${counts.failed} failed${unrun ? `, ${unrun} did not run` : ''}.`);
    lines.push(`| #${item.issue} | ${item.title} | ${red ? 'failed' : 'passed'} | ${counts.ran} | ${counts.failed + unrun} |`);
    if (red) failed += 1;
  });
  const summary = [
    `### Flaky tests repeated with no retry, this runner's share of ${REPEATS} times each (#2545)`,
    '',
    '| Issue | Test | Result | Repeats run | Repeats failed |',
    '|---|---|---|---|---|',
    ...lines,
  ].join('\n');
  console.log(`\n${summary}`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (failed + unlisted > 0) {
    console.error(`${failed} test(s) failed a repeat and ${unlisted} could not be run: a fix that closes a flaky issue passes all ${REPEATS} repeats of each of its tests, over all of the job's runners.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'plan') {
    await plan(process.env);
  } else if (process.argv[2] === 'run' && process.argv[3]) {
    run(process.argv[3], process.env);
  } else {
    console.error('usage: node scripts/flaky-repeat.mjs plan | run <tests.json>');
    process.exit(2);
  }
}
