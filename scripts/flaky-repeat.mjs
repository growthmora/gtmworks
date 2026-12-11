// A pull request that closes a `flaky` issue repeats that issue's tests 50 times, with no retry, before it can merge
// (#2545, docs/testing.md "Recording an unstable test"). The `specs` stage repeats only the spec files a pull request
// changes, so a fix made in the app's code or in a shared helper ran its test once, like every other test, and the test
// came back; and ten repeats prove little of a fault that fails one run in 24 (65% clean), where 50 pass clean 12% of the
// time. A test is named by the issue: its title without `Flaky browser test: `, and every line of the body's
// `## Also records` list (#2544), each `<file> › <describe …> › <name>`.
//
//   node scripts/flaky-repeat.mjs plan
//       reads PR_BODY, EVENT_NAME, EVENT_ACTION, BODY_CHANGED, PR_BODY_FROM and BASE_FROM (the event's payload) and REPO; reads each issue
//       the body closes once, through `gh api`; writes `flaky-repeat=true|false` and `flaky-tests=<json>` to GITHUB_OUTPUT
//   node scripts/flaky-repeat.mjs run <tests.json>
//       repeats each test (ci.sh flaky-repeat, with the lanes up): says how many repeats ran and how many failed; exits 1
//       when one failed
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { alsoRecordItems } from './flaky-record.mjs';

/** The repeats of each test. A test that fails 1 run in 24 passes 10 clean runs 65% of the time ((23/24)^10) and 50 runs
 * 12% of the time; a fault of 1 in 10 passes 50 runs 0.5% of the time. */
export const REPEATS = 50;

const PREFIX = 'Flaky browser test: ';
const SEPARATOR = ' › ';
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
 * ends in `…` and is matched by its leading part. */
export function testOf(line) {
  let text = String(line ?? '').trim();
  if (text.startsWith(PREFIX)) text = text.slice(PREFIX.length);
  text = text.replace(/\s+\(#\d+\)$/, '');
  const cut = text.endsWith('…');
  if (cut) text = text.slice(0, -1).trimEnd().replace(/ ›$/, '');
  const [file, ...path] = text.split(SEPARATOR);
  if (!/^[\w./@-]+\.spec\.ts$/.test(file) || path.length === 0 || !path.join('')) return null;
  return {
    title: text,
    file,
    fileFilter: `(?:^|/)${escape(file)}$`,
    grep: `(?:^|\\s)${escape(path.join(' '))}${cut ? '' : '$'}`,
    cut,
  };
}

const labelNames = labels => (labels ?? []).map(label => (typeof label === 'string' ? label : label?.name));

/** The tests a pull request body asks to repeat, from the issues it closes (each as read: number, title, labels, body):
 * for each one labelled `flaky`, the test its title names and every line of its body's `## Also records` list, once each.
 * `unread` lists an issue whose title names no test, for the run to say so; an issue with no flaky label has none. */
export function testsToRepeat(body, issues, options) {
  const closed = new Set(closedIssues(body, options));
  const tests = [];
  const unread = [];
  const seen = new Set();
  for (const issue of [...issues].sort((a, b) => a.number - b.number)) {
    if (!closed.has(issue.number) || issue.pull_request || !labelNames(issue.labels).includes('flaky')) continue;
    const own = testOf(issue.title);
    if (!own) unread.push({ issue: issue.number, title: issue.title });
    for (const found of [own, ...alsoRecordItems(issue.body).map(testOf)]) {
      if (!found || seen.has(found.title)) continue;
      seen.add(found.title);
      tests.push({ issue: issue.number, ...found });
    }
  }
  return { tests, unread };
}

/** The issues whose tests this event's run repeats. A pull request that is opened, pushed to or reopened repeats what its
 * body closes. A body edited alone repeats only when the edit gains a closing line (the edit's own run is where a line
 * added after a run gets its verdict), so a bot rewriting a summary in the body repeats nothing again, and a closing line
 * taken off is no gain. An edit that retargets the pull request moves the diff and counts as a push; an edit with no
 * earlier body to compare repeats. Only a pull request has a body: the queue, main and a manual run repeat nothing here. */
export function issuesToRead({ event, action, body, before, baseChanged }) {
  if (event !== 'pull_request') return [];
  const now = closedIssues(body);
  if (action !== 'edited' || baseChanged || before === undefined || before === null) return now;
  const was = new Set(closedIssues(before));
  return now.some(number => !was.has(number)) ? now : [];
}

/** How many repeats ran and how many failed in one Playwright JSON report. A repeat is one test entry of a spec; one that
 * passed only on a retry is flaky and counts as failed (the stage allows no retry), and a skipped one ran nothing. */
export function repeatCounts(report) {
  const counts = { ran: 0, failed: 0 };
  const walk = suite => {
    for (const spec of suite?.specs ?? []) for (const test of spec.tests ?? []) {
      if (test.status === 'skipped' || (test.results ?? []).length === 0) continue;
      counts.ran += 1;
      if (test.status !== 'expected') counts.failed += 1;
    }
    for (const child of suite?.suites ?? []) walk(child);
  };
  for (const suite of report?.suites ?? []) walk(suite);
  return counts;
}

/** How many tests of a `--list` report: each project a test is in counts. */
export function listedCount(report) {
  let count = 0;
  const walk = suite => {
    for (const spec of suite?.specs ?? []) count += (spec.tests ?? []).length;
    for (const child of suite?.suites ?? []) walk(child);
  };
  for (const suite of report?.suites ?? []) walk(suite);
  return count;
}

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

function plan(env) {
  const repo = env.REPO;
  // An edit that did not touch the body (a title, a label) carries no earlier body: it gains no closing line.
  const before = env.BODY_CHANGED === 'true' ? env.PR_BODY_FROM ?? '' : env.PR_BODY;
  const numbers = issuesToRead({ event: env.EVENT_NAME, action: env.EVENT_ACTION, body: env.PR_BODY, before, baseChanged: Boolean(env.BASE_FROM) });
  const issues = numbers.map(number => readIssue(repo, number)).filter(Boolean);
  const { tests, unread } = testsToRepeat(env.PR_BODY, issues, { repo });
  for (const issue of issues.filter(item => !item.pull_request && labelNames(item.labels).includes('flaky'))) {
    console.log(`#${issue.number} is labelled flaky: ${tests.filter(item => item.issue === issue.number).length} test(s) to repeat ${REPEATS} times.`);
  }
  for (const { issue, title } of unread) console.log(`::warning::#${issue} is labelled flaky but its title names no test (${title}); only its "## Also records" list is repeated.`);
  if (numbers.length === 0) console.log('This run repeats no flaky test.');
  output('flaky-repeat', tests.length > 0 ? 'true' : 'false');
  output('flaky-tests', JSON.stringify(tests));
}

function run(file, env) {
  const tests = JSON.parse(readFileSync(file, 'utf8'));
  const dir = mkdtempSync(join(tmpdir(), 'flaky-repeat-'));
  const playwright = (args, extra = {}) => spawnSync('npx', ['playwright', 'test', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...extra });
  const lines = [];
  let failed = 0;
  let broken = 0;
  tests.forEach((item, index) => {
    const filters = [item.fileFilter, '--grep', item.grep];
    const listed = playwright([...filters, '--list', '--reporter=json']);
    const count = listed.status === 0 ? listedCount(JSON.parse(listed.stdout || '{}')) : -1;
    if (count === 0) {
      console.log(`::warning::#${item.issue}: no test is titled "${item.title}" any more, so there is nothing of it to repeat.`);
      lines.push(`| #${item.issue} | ${item.title} | no such test | 0 | 0 |`);
      return;
    }
    if (count < 0) {
      console.log(`::error::#${item.issue}: Playwright could not list "${item.title}": ${(listed.stderr || '').trim().split('\n')[0]}`);
      lines.push(`| #${item.issue} | ${item.title} | could not be listed | 0 | 0 |`);
      broken += 1;
      return;
    }
    const json = join(dir, `${index}.json`);
    console.log(`::group::#${item.issue}: ${item.title} (${count} test${count === 1 ? '' : 's'} × ${REPEATS} repeats)`);
    const result = spawnSync('npx', ['playwright', 'test', ...filters, `--repeat-each=${REPEATS}`, '--retries=0'], {
      stdio: 'inherit',
      env: { ...env, PLAYWRIGHT_JSON_OUTPUT_FILE: json, PLAYWRIGHT_HTML_REPORT: join('playwright-report', `html-${index + 1}`) },
    });
    console.log('::endgroup::');
    let counts = { ran: 0, failed: 0 };
    try { counts = repeatCounts(JSON.parse(readFileSync(json, 'utf8'))); } catch { /* no report: the run broke before a test ran */ }
    const wanted = count * REPEATS;
    // A repeat that did not run (a worker that died, a run cut off) is no pass; Playwright's own exit status counts too.
    const unrun = Math.max(0, wanted - counts.ran);
    const bad = counts.failed + unrun > 0 || result.status !== 0;
    console.log(`#${item.issue}: ${item.title}: ${counts.ran} of ${wanted} repeats ran, ${counts.failed} failed${unrun ? `, ${unrun} did not run` : ''}.`);
    lines.push(`| #${item.issue} | ${item.title} | ${bad ? 'failed' : 'passed'} | ${counts.ran} | ${counts.failed + unrun} |`);
    if (bad) failed += 1;
  });
  const summary = [
    `### Flaky tests repeated ${REPEATS} times with no retry (#2545)`,
    '',
    '| Issue | Test | Result | Repeats run | Repeats failed |',
    '|---|---|---|---|---|',
    ...lines,
  ].join('\n');
  console.log(`\n${summary}`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  if (failed + broken > 0) {
    console.error(`${failed} test(s) failed a repeat and ${broken} could not be run: a fix that closes a flaky issue passes all ${REPEATS} repeats of each of its tests.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'plan') {
    plan(process.env);
  } else if (process.argv[2] === 'run' && process.argv[3]) {
    run(process.argv[3], process.env);
  } else {
    console.error('usage: node scripts/flaky-repeat.mjs plan | run <tests.json>');
    process.exit(2);
  }
}
