import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rules } from './ci-classify.mjs';
import { closedBy } from './closing-keywords.mjs';
import { TICKET, untickedFindings } from './finding.mjs';
import { RECORDER_LOGIN } from './flaky-ledger.mjs';
import { alsoRecords, recordingIssue } from './flaky-record.mjs';
import { firstLineOf, pages, post as write, realGh } from './gh-rest.mjs';
import { charterWith } from './hermes-charter.mjs';
import { labelNames } from './issue-state.mjs';

// `Full suite after merge` (.github/workflows/full-suite.yml, #2800, decision 0175, ADR 0055) runs the whole suite after
// the merge and blocks nothing, so its failures become tickets: one `priority:p0`, `ready-for-agent` issue for the failing
// tests of a browser shard or the fast job's component or node tests (#3633) that failed the same way (`faultOf`: one root
// cause, each test an acceptance line, #3848, #4182), and one per failing job whose failure names no test (an install
// area, the cloud walk, a shard that never reached its tests). A test that
// failed and then passed on its retry is not here: flaky-record files it in its `flaky` issue (#1220). A test or job whose ticket is still open gets a comment instead of a second ticket,
// found by its title as flaky-record finds a flaky test's issue (`recordingIssue`, its "## Also records" list included).
// A run on a commit older than the fix that closed a test's ticket failed for the fault already fixed (#3033: a run on
// 4de5e86 ended after #3015 closed #3007 and opened #3033 for it), so it comments on that closed ticket and opens none.
// Who closed the ticket is read from GraphQL, the `closer` of its last close: a merged pull request's merge commit, or a
// commit, is the fix, and a close with no closer (a person's) has none (#3513). REST cannot tell a merge-queue close from a
// person's, and a pull request's body read now may have been edited since its merge to close the ticket, so the REST
// paths are only for when GraphQL cannot be read: the close's own commit or a commit referenced just before it, then the
// pull request merged as it closed whose body closes the ticket (#3499).
// A failing job whose failure names no test is evidence, not a repair of its own (#3598): run 49889974857 turned one fault
// (Docker Hub refusing the runner's sign-in, and a checkout cut short) into 22 job tickets, 22 sessions and competing pull
// requests. The jobs of a run are gathered into one CI incident (`INCIDENT_TITLE`, `area:ci`), with a check for each job
// and its causes told apart by the step each failed at; a later run while it is open comments on it with its own
// evidence, and adds a job new to it to its checks unless a session is building it (`building`), never dropping one. A
// job whose own ticket from before (`Full suite after merge fails: job <name>`) is still open gets its comment there.
// A test's ticket is held back so, and so is a job of an incident whose failing tests the newest closed incident held
// each of, by its name (#3873: a run on a commit before #3865's fix opened #3873 for the test #3865 held). A job that
// names no test is held back by the fault its log names (`logFault`, an install area's failed check), when the closed
// incident held that same fault of that same job (#4902: #4898 opened for the fault #4866 held): the job's name alone is
// not its fault, so another fault of the job, or a log that names none or cannot be read, is a new ticket. The closed
// incident holds what its body lists and what the workflow's own comments of later runs do (#4953: #4947 named its fault
// in a comment alone, and #4952 opened for it).
// The fix is the commit of the ticket's last close, a completed one, and only a fix `main` holds counts; a
// comment there that fails opens the ticket after all, so the failure is never left unrecorded (#2927).
// A test whose file an open findings ticket names (scripts/finding.mjs), in a line not ticked yet or in that line's brief,
// has a session already: its evidence is a comment there and it opens no ticket, so one fault is not built twice (#4592:
// #4574 named the file, #4580 was opened for the same failure while #4574 was being built, and two pull requests came).
// The reports folder holds each shard's browser-times-<shard>/times.json, the fast job's fast-tests/ (#3633) and each
// failed shard of the node tests' node-tests-<shard>/, of the same shape (#4182).
// Usage: node scripts/full-suite-tickets.mjs <jobs jsonl> <reports folder> <sha> <run url>
//          prints one line of JSON per ticket: { title, body, comment }, and a test's { olderThanFix, onFinding, tests, files }
//          (it reads no job's log, so it names no fault of a job)
//        node scripts/full-suite-tickets.mjs file <jobs jsonl> <reports folder> <sha> <run url>
//          (the `tickets` job) files each ticket: a comment on its open ticket, on the closed one whose fix the run lacks,
//          on the findings ticket that names its file, or a new ticket; exits 1 when one could not be filed. Needs GH_TOKEN and GITHUB_REPOSITORY; calls `gh api` alone.

const ansi = /\u001b\[[0-9;]*m/g;
const firstLine = message => (message ?? '').replace(ansi, '').split('\n').map(line => line.trim()).find(Boolean) ?? 'no error message';
const quote = text => `\`${text.replaceAll('`', "'")}\``;

/** How a browser test failed, in one line: its first error line and, where that says only which matcher failed, what
 * tells the cause apart (#4182): the locator that was not as expected (which of several it was left out), a locator that
 * found two elements, or the line of the test that compared. `shared` says whether it names something on the page, so tests
 * of other files that failed the same way failed for the same reason: the frame's head hidden by one change broke
 * `layout-walk`, `role-check`, `app` and `design-components` at once, and opened ten tickets (run 50641195036). */
export function faultOf(message, next) {
  const text = String(message ?? '').replace(ansi, '');
  const first = firstLine(text);
  // A test that ran out of time says what it was waiting for in its next error.
  const waited = /^Test timeout of /.test(first) && /waiting for ((?:getBy|locator|frameLocator|navigation).+)$/m.exec(String(next ?? '').replace(ansi, ''))?.[1];
  if (waited) return { failure: `${first.replace(/\.$/, '')}: waiting for ${waited}`, shared: false };
  const twice = /strict mode violation: (.+ resolved to \d+ elements)/.exec(text)?.[1];
  if (twice && !first.includes(twice)) return { failure: `${first}: ${twice}`, shared: true };
  const locator = /^Locator:\s+(.+)$/m.exec(text)?.[1].replace(/(?:\.(?:first|last)\(\)|\.nth\(-?\d+\))+$/, '');
  if (locator && !first.includes(locator)) return { failure: `${first}: ${locator}`, shared: true };
  const compared = /^Error: expect\(received\)/.test(first) && /^>\s*\d+ \|\s*(\S.*)$/m.exec(text)?.[1];
  return { failure: compared ? `${first}: ${compared}` : first, shared: false };
}

/** An id or a time a run makes anew (a UUID, or eight or more hexadecimal digits with a number among them, with the fraction
 * after them), which is no part of the fault: #4581 and #4610 were one fault on the profiles `co-744e7cac…` and
 * `co-d54ff604…`, and #4927 and #4943 one that settled at `1798126264.586672` and at `1798126360.7430584`. */
const RUN_VALUE = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|(?<![0-9a-z])(?=[a-f]*\d)[0-9a-f]{8,}(?:\.\d+)?(?![0-9a-z])/gi;
/** The line `fail` of scripts/ci-install-lib.sh prints, by the areas' own prefixes (`fail_prefix`); a new prefix is added
 * here, and tests/full-suite-tickets.test.mjs fails until it is. */
const FAILED_CHECK = /^(?:[a-z-]+ )*(?:install|pages switch) check failed: (.+)$/;
const ASSERTION = /^AssertionError \[ERR_ASSERTION\]: (.+)$/;
// How far above the failed check's line its assertion is looked for: Node prints the assertion, its values and its stack.
const ASSERTION_LINES = 100;

/** The fault of a job whose runner was shut down (#5449): the runner prints it, and it is no check's failure. */
export const RUNNER_SHUTDOWN = 'the runner received a shutdown signal before the job ended';
const SHUTDOWN = rules.find(({ cause }) => cause === 'runner shutdown').pattern;
/** The fault of a job whose runner GitHub lost (#5650): it leaves no log, and only its check run's annotation says so. */
export const RUNNER_LOST = 'GitHub lost the runner before the job ended, so the job has no log';
const LOST = /^The (?:hosted|self-hosted) runner\b.* lost communication with the server/;

/** The fault a job's log names, in one line, or undefined (#4902): in an install area's, the sentence of the last line `fail` of
 * scripts/ci-install-lib.sh printed, whatever the area's prefix, with what stands above it: each check the pages switch
 * missed, as its sentence only counts them, and the message of the last assertion (with its values when it has no message
 * of its own). The ids and times a run makes anew are masked, so the same fault reads the same in every run. A log with no
 * failed check whose runner was shut down names that (`RUNNER_SHUTDOWN`). */
export function logFault(log) {
  const printed = String(log ?? '').replace(ansi, '').split('\n').map(line => line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, ''));
  const lines = printed.map(line => line.trim());
  const said = lines.map(line => FAILED_CHECK.exec(line)?.[1]);
  const at = said.findLastIndex(Boolean);
  // The runner's own line is not indented; one a failed test quotes is.
  if (at === -1) return printed.some(line => SHUTDOWN.test(line)) ? RUNNER_SHUTDOWN : undefined;
  const above = lines.slice(said.findLastIndex((sentence, index) => sentence && index < at) + 1, at);
  const missed = above.map(line => /^MISSED: (.+)$/.exec(line)?.[1]);
  const near = above.slice(-ASSERTION_LINES);
  const thrown = near.findLastIndex(line => ASSERTION.test(line));
  const message = ASSERTION.exec(near[thrown])?.[1];
  const assertion = message?.endsWith(':') ? [message, near.slice(thrown + 1).find(Boolean)].join(' ') : message;
  return [said[at], ...missed, assertion].filter(Boolean).map(text => text.replace(RUN_VALUE, '…').slice(0, 300)).join(': ');
}

/** Reads the fault a job's log names (`logFault`) through `gh api`. A log that cannot be read names none, unless the
 * job's annotations say its runner was lost (`RUNNER_LOST`); a job's id is its check run's. */
export const logFaults = ({ repository, gh, log = console.log }) => job => {
  if (!job.id) return undefined;
  const path = `repos/${repository}/actions/jobs/${job.id}/logs`;
  const read = () => {
    try { return gh(['api', path]); }
    catch (error) {
      // A newer gh holds back a log with colours in it, as every job's has, until it is told to print them (#4943); an
      // older one does not know the flag. `logFault` takes the colours off.
      if (!String(error?.stderr).includes('--allow-escape-sequences')) throw error;
      return gh(['api', path, '--allow-escape-sequences']);
    }
  };
  try { return logFault(read()); }
  catch (error) {
    try {
      const annotations = JSON.parse(gh(['api', `repos/${repository}/check-runs/${job.id}/annotations`]));
      if (annotations.some(({ message }) => LOST.test(message))) return RUNNER_LOST;
    }
    catch (unread) { log(`::warning::could not read the annotations of ${job.name} (${firstLineOf(unread)})`); }
    log(`::warning::could not read the log of ${job.name} (${firstLineOf(error)}); its fault is not named`);
    return undefined;
  }
};

// The jobs whose failure is no ticket of its own: `check` only reads the others, this ticket job and flaky-record judge
// nothing, the image cache warm-up never fails a run, and the navigation budgets keep their own `budget-regression`
// issue (#1223).
const QUIET = new Set(['check', 'tickets', 'flaky-record', 'supabase-images', 'budgets']);
// Past this many ways of failing in one run the cause is rarely each test's own (a stack that did not start, a broken
// build): each failing job gets one ticket that lists its tests, so one fault opens no wall of tickets.
export const TEST_TICKET_LIMIT = 10;
/** A ticket's labels: a category and a state, as every issue carries (docs/agents/triage-labels.md), and its priority. */
export const TICKET_LABELS = ['bug', 'priority:p0', 'ready-for-agent'];
/** The CI incident's labels: a ticket's, and its area, as every finding of CI carries (#3598). */
export const INCIDENT_LABELS = [...TICKET_LABELS, 'area:ci'];

/** A job's name inside this workflow: the caller's prefix (`suite / `) taken off. */
export const jobName = name => String(name ?? '').replace(/^.+? \/ /, '');

/** The failing tests of every shard's report: failed on every attempt (`unexpected`), never one that passed on its retry. */
export function failingTests(shards) {
  const tests = [];
  for (const { shard, report } of shards) {
    const walk = (suite, path) => {
      const here = suite.title && suite.title !== suite.file ? [...path, suite.title] : path;
      for (const spec of suite.specs ?? []) for (const run of spec.tests ?? []) {
        if (run.status !== 'unexpected') continue;
        const failed = (run.results ?? []).find(item => item.status !== 'passed' && item.status !== 'skipped');
        tests.push({ shard, name: [suite.file, ...here, spec.title].join(' › '), where: `tests/${suite.file}:${spec.line}`, ...faultOf(failed?.error?.message, failed?.errors?.[1]?.message) });
      }
      for (const child of suite.suites ?? []) walk(child, here);
    };
    for (const suite of report.suites ?? []) walk(suite, []);
  }
  return tests;
}

/** The job that ran a shard: `browser-times-3` was run by `integration (3)`, and a job of its own (`smoke`, `chat-open`)
 * by itself. */
const shardJob = shard => (/^\d+$/.test(shard) ? `integration (${shard})` : shard);

/** A path inside the checkout, from the runner's absolute one. */
const checkoutPath = path => String(path ?? '').replace(/^.*?\/(?=tests\/)/, '');

/** What a component test still running when its step was stopped at its limit failed with (#3690). */
const STOPPED = 'never finished: still running when the components step was stopped (scripts/ci-fast.mjs stops it at its time limit)';

/** The fast job's failing tests (#3633): its component tests from Vitest's JSON report, and its node tests as
 * scripts/node-test-failures.mjs writes them, so a failing `fast` job names them as a browser shard does. Each names
 * the fast step it failed in. A `components` step stopped at its limit writes no JSON report; each file it still ran
 * (scripts/vitest-unfinished.mjs) is a failing test then, with the last of its tests reported started (#3690). */
export function fastTests({ components, node = [], unfinished = [] } = {}) {
  const tests = [];
  for (const file of components?.testResults ?? []) {
    const path = checkoutPath(file.name);
    const failed = (file.assertionResults ?? []).filter(item => item.status === 'failed');
    for (const item of failed) {
      tests.push({ kind: 'component', step: 'components', name: [path, ...(item.ancestorTitles ?? []), item.title].join(' › '), where: item.location ? `${path}:${item.location.line}` : path, failure: firstLine(item.failureMessages?.[0]) });
    }
    // A file's own error (it did not load, a hook threw, also after a test of it failed, #3638's review) is a failure of
    // its own, and so is a failed file that names no error and no failed test.
    if (file.message || (failed.length === 0 && file.status === 'failed')) tests.push({ kind: 'component', step: 'components', name: path, where: path, failure: firstLine(file.message) });
  }
  for (const { file, last } of unfinished) {
    const path = checkoutPath(file);
    const hint = last?.names?.length ? `the last of its tests reported started: ${last.names.join(' › ')}${last.line ? ` (line ${last.line})` : ''}` : 'none of its tests was reported started';
    tests.push({ kind: 'component', step: 'components', name: path, where: path, failure: `${STOPPED}; ${hint}` });
  }
  for (const item of node) tests.push({ kind: 'node', step: 'node', name: `${item.file} › ${item.name}`, where: item.line ? `${item.file}:${item.line}` : item.file, failure: firstLine(item.failure) });
  return tests;
}

/** The red steps of the fast job, or of a shard of the node tests, that none of its named tests failed in (lint, typecheck, a test step whose report named
 * nothing), or undefined when the job wrote no step results: then its tests account for nothing on their own (#3638's
 * review). */
const unnamedSteps = (fast, tests) => fast?.steps?.filter(({ name, result }) => (result === 'failure' || result === 'cancelled')
  && !tests.some(test => test.step === name)).map(({ name }) => name);

/** A ticket's title: GitHub refuses one over 256 characters, so a longer one is cut the same way on every run. */
export function ticketTitle(what) {
  const title = `Full suite after merge fails: ${what}`;
  return title.length > 256 ? `${title.slice(0, 255)}…` : title;
}

export const charter = charterWith('The fault is in gtmworks\'s own code or test, named above; the session that fixes it writes here which of the four answers its fix is ("Hermes has it: …" · "New work of Agents: built in gtmworks\'s plugin, beside Hermes\'s code" · "About people: …" · "A removal") before it starts.');

function ticket({ title, what, detail, sha, runUrl, lines, checks, perTest, files }) {
  const body = [
    `${what} failed in \`Full suite after merge\` on \`main\` at ${sha} ([run](${runUrl})). That workflow runs the whole suite after each merge and blocks nothing (decision 0175, ADR 0055, #2800), so this ticket is how its failure reaches a fix. Each later run where it fails again adds a comment below.`,
    '',
    ...lines,
    '',
    '## Acceptance',
    '',
    ...(checks ?? [`- [ ] ${detail} passes again on \`main\`: the fault is fixed at its cause, never by skipping, quarantining or weakening the test.`]),
    '- [ ] A test proves the fix where the fault was not the test\'s own.',
    '',
    charter,
  ].join('\n');
  const comment = [`Failed again at ${sha} ([run](${runUrl})):`, '', ...lines].join('\n');
  if (!perTest) return { title, body, comment };
  // The fix's commit is known only once the closed ticket's events are read, so the filing puts it in place of @FIX@.
  const olderThanFix = [`Failed at ${sha} ([run](${runUrl})), a commit older than @FIX@, the fix that closed this ticket: the run did not have the fix, so this ticket stays closed and no new one is opened (#3033).`, '', ...lines].join('\n');
  const onFinding = [`Failed in \`Full suite after merge\` on \`main\` at ${sha} ([run](${runUrl})). This findings ticket already names the test's file, so the evidence is here and no ticket of its own is opened (#4592); if the test still fails once this ticket is closed, the next run opens one.`, '', ...lines].join('\n');
  return { title, body, comment, olderThanFix, onFinding, tests: perTest, files };
}

/** Whether a text names each of these files, by its whole path or its whole name: `frame.spec.ts` is not named by
 * `app-frame.spec.ts`, nor by a file of that name in another folder. */
const namesFiles = (text, files) => {
  const words = new Set((text.match(/[\w./-]+/g) ?? []).map(word => word.replace(/^\.\/|\.+$/g, '')));
  return files.every(file => words.has(file) || words.has(basename(file)));
};

/** Whether a test's ticket holds each of these tests, by its title or its acceptance lines (#4182): tests that failed
 * together share a ticket named for how they failed, so a later run where fewer of them fail finds it by their names. */
export const holdsTests = (issue, tests) => String(issue.title).startsWith(ticketTitle('')) && issue.title !== INCIDENT_TITLE
  && tests.every(name => issue.title === ticketTitle(name) || String(issue.body ?? '').includes(`- [ ] \`${name}\` passes again`)
    || String(issue.body ?? '').includes(`- [x] \`${name}\` passes again`));

/** The CI incident's title: the failing jobs of a run that name no failing test are checks of one (#3598). */
export const INCIDENT_TITLE = ticketTitle('CI incident, jobs that named no failing test');
/** GitHub refuses an issue's body or a comment over 65,536 characters; the incident keeps under it with room to spare. */
export const BODY_LIMIT = 65000;
/** The incident's first closing check: a job's check added later goes before it. */
const FAULT_CHECK = '- [ ] Each fault is fixed at its cause, never by skipping, quarantining or weakening a test or a check.';
/** A job's check on the incident: the words that find it again in the incident's body. */
const jobCheck = name => `The job \`${name}\` passes again on \`main\``;
const checkLine = (job, sha, runUrl) => `- [ ] ${jobCheck(job.name)} (${job.step ? `failed at the step \`${job.step}\`` : 'no failed step recorded'}, [job](${job.url}), at ${sha}, [run](${runUrl})).`;
/** The line that names a job's fault from its log, under the job's own (#4902). It holds the job's name and the whole fault,
 * so a closed incident's body that holds the line held that fault of that job. */
const faultLines = job => job.fault ? [`  - \`${job.name}\` names its fault${job.fault === RUNNER_LOST ? '' : ' in its log'}: ${quote(job.fault)}`] : [];
const causeOf = job => job.step ? `The step \`${job.step}\`` : 'No failed step recorded';
const names = jobs => jobs.map(job => `\`${job.name}\``).join(', ');
/** Each job's evidence lines, under the cause it shares with others: the step it failed at. `marked` names the jobs
 * new to the incident; without `tests`, a job's failing tests are left to the comments. */
function causes(jobs, { marked = new Set(), tests = true } = {}) {
  const groups = new Map();
  for (const job of jobs) groups.set(causeOf(job), [...(groups.get(causeOf(job)) ?? []), job]);
  return [...groups].flatMap(([cause, group]) => [
    `### ${cause} (${group.length} ${group.length === 1 ? 'job' : 'jobs'})`,
    '',
    ...group.flatMap(job => [`${job.line}${marked.has(job.name) ? ' New to this incident.' : ''}`, ...faultLines(job), ...(tests ? job.tests : [])]),
    '',
  ]);
}

/** Lines cut into texts of at most `limit` characters, each starting with `head`; a single longer line is cut short. */
export function chunks(head, lines, limit = BODY_LIMIT) {
  const out = [];
  let text = head;
  for (const raw of lines) {
    const line = raw.length > limit - head.length - 2 ? `${raw.slice(0, limit - head.length - 3)}…` : raw;
    if (text.length + 1 + line.length > limit) { out.push(text); text = head; }
    text += `\n${line}`;
  }
  if (text !== head || out.length === 0) out.push(text);
  return out;
}

/** The failing tests of the jobs, as comments under the limit, for an incident whose body cannot hold them. */
const testComments = (jobs, sha) => chunks(`The failing tests of the run at ${sha}, by job:\n`, jobs.filter(job => job.tests.length > 0).flatMap(job => [`- [${job.name}](${job.url}):`, ...job.tests]))
  .filter(() => jobs.some(job => job.tests.length > 0));

/** The CI incident for failing jobs (#3598): its body, with a check for each job, under GitHub's limit, and the comments
 * that carry the failing tests the body cannot hold. `after` is the incident being built that these jobs failed beside. */
export function incidentTicket({ jobs, sha, runUrl, after }) {
  const body = tests => [
    `${jobs.length} ${jobs.length === 1 ? 'job' : 'jobs'} failed in \`Full suite after merge\` on \`main\` at ${sha} ([run](${runUrl})), and named no failing test of their own. That workflow runs the whole suite after each merge and blocks nothing (decision 0175, ADR 0055, #2800), so this ticket is how its failure reaches a fix.`,
    '',
    ...(after === undefined ? [] : [`These jobs failed while #${after}, the incident before, was being built, so they are an incident of their own rather than a change to the body a session builds from.`, '']),
    'The jobs are the evidence of one incident, not separate repairs (#3598): one session owns it, reads each job below, and fixes each cause it finds at its cause. Jobs that failed at the same step may still have separate causes; each is told apart in the pull request, and none is dropped. Each later run where jobs fail again adds a comment below with its own evidence, and a job new to the incident is added to the checks while nobody is building it.',
    '',
    '## Causes',
    '',
    `Grouped by the step each job failed at.${tests ? '' : ' The jobs\' failing tests are too many for this body: they are in the comments below.'}`,
    '',
    ...causes(jobs, { tests }),
    '## Acceptance',
    '',
    ...jobs.map(job => checkLine(job, sha, runUrl)),
    FAULT_CHECK,
    '- [ ] A test proves each fix where the fault was not a test\'s own.',
    '',
    charter,
  ].join('\n');
  const whole = body(true);
  if (whole.length <= BODY_LIMIT) return { title: INCIDENT_TITLE, body: whole, comments: [] };
  return { title: INCIDENT_TITLE, body: body(false), comments: testComments(jobs, sha) };
}

/** The incident's comments for a later run: its evidence by cause, the jobs new to it marked and named, each comment
 * under GitHub's limit. A job is named as added only once its check is written. */
function incidentComments({ jobs, sha, runUrl, added = [] }) {
  const note = added.length === 0 ? [] : [`Added to this ticket's checks: ${names(added)}.`, ''];
  return chunks(`Failed again at ${sha} ([run](${runUrl})):\n`, [...note, ...causes(jobs, { marked: new Set(added.map(job => job.name)) })]
    .join('\n').trimEnd().split('\n'));
}

/** The incident's body with a check added for each job it lacks, its fault under it, before its closing checks. */
export function withChecks(body, jobs, sha, runUrl) {
  const lines = String(body ?? '').split('\n');
  const at = lines.findIndex(line => line === FAULT_CHECK);
  const added = jobs.flatMap(job => [checkLine(job, sha, runUrl), ...faultLines(job)]);
  if (at === -1) return [...lines, ...added].join('\n');
  return [...lines.slice(0, at), ...added, ...lines.slice(at)].join('\n');
}
/** Whether the incident's body already holds a check for the job. */
export const holdsJob = (body, name) => String(body ?? '').includes(jobCheck(name));

/** A failing test's line in an incident, up to its place (`tests/<file>:<line>`), which a fix to the test may move. */
const testName = test => `  - \`${test.name}\` (`;

/** The tickets a run's failures open or comment on: a failing test each, and one CI incident for every failing job whose
 * failure names no test (#3598); past the limit, the failing jobs list their tests in the incident. `nodes` holds the
 * reports of each shard of the node tests that failed, by its job's name (`node (2)`), in the fast job's shape. `faultIn`
 * gives the fault of a job that names no test, from its log or its annotations (`logFaults`). */
export function tickets({ jobs, shards, fast, nodes = {}, sha, runUrl, faultIn = () => undefined }) {
  const steps = { fast, ...nodes };
  const failed = jobs.map(job => ({ ...job, name: jobName(job.name) }))
    .filter(job => (job.conclusion === 'failure' || job.conclusion === 'timed_out') && !QUIET.has(job.name));
  const tests = [
    ...failingTests(shards).map(test => ({ ...test, kind: 'browser', job: shardJob(test.shard) })),
    ...Object.entries(steps).flatMap(([job, report]) => fastTests(report).map(test => ({ ...test, job }))),
  ];
  const testsOf = job => tests.filter(test => test.job === job.name);
  const out = [];
  // Tests of one run that failed the same way share a ticket (#3848: one root cause, one session): in one file, or in any
  // file when the failure names what was wrong on the page (`faultOf`).
  const fileOf = test => test.where.replace(/:\d+$/, '');
  const groups = Map.groupBy(tests, test => `${test.shared ? '' : fileOf(test)}\0${test.failure}`);
  const perTest = groups.size <= TEST_TICKET_LIMIT;
  if (perTest) {
    for (const group of groups.values()) {
      const [first] = group;
      const lines = group.map(test => `- \`${test.name}\`, ${/^\d+$/.test(test.shard ?? '') ? `shard ${test.shard}` : `job \`${test.job}\``}: ${quote(test.failure)}`);
      if (group.length === 1) {
        out.push(ticket({
          title: ticketTitle(first.name), what: `The ${first.kind} test \`${first.where}\``, detail: 'The test', sha, runUrl, perTest: [first.name], files: [fileOf(first)], lines,
        }));
        continue;
      }
      const files = [...new Set(group.map(fileOf))];
      out.push(ticket({
        title: ticketTitle(files.length === 1 ? `${files[0]} › ${first.failure}` : first.failure), what: `The ${first.kind} tests in ${files.map(file => `\`${file}\``).join(', ')}`, sha, runUrl, perTest: group.map(test => test.name), files, lines,
        checks: group.map(test => `- [ ] \`${test.name}\` passes again on \`main\` (\`${test.where}\`): the fault is fixed at its cause, never by skipping, quarantining or weakening the test.`),
      }));
    }
  }
  const incident = [];
  for (const job of failed) {
    const own = testsOf(job);
    // The fast job runs checks beside its tests: its named tests stand for it only when they account for each red step.
    const unnamed = job.name in steps ? unnamedSteps(steps[job.name], own) : [];
    if (perTest && own.length > 0 && unnamed?.length === 0) continue;
    const url = job.html_url ?? runUrl;
    const step = job.step || undefined;
    const also = own.length > 0 && unnamed?.length ? `; the steps ${names(unnamed.map(name => ({ name })))} failed naming no test` : '';
    const line = `- [${job.name}](${url}): ${job.conclusion === 'timed_out' ? 'timed out' : 'failed'}${step ? ` at the step \`${step}\`` : ''}${own.length > 0 ? `, ${own.length} tests failed${also}:` : ', and named no failing test.'}`;
    const tests = own.map(test => `${testName(test)}\`${test.where}\`): ${quote(test.failure)}`);
    const fault = own.length === 0 ? faultIn(job) : undefined;
    const evidence = [line, ...faultLines({ name: job.name, fault }), ...tests];
    // The comment its own ticket from before gets, while that ticket is open.
    const { title, comment } = ticket({ title: ticketTitle(`job ${job.name}`), what: `The job \`${job.name}\``, detail: 'The job', sha, runUrl, lines: evidence });
    // The tests it names, as an incident's body lists them (`testName`) up to their place, which a fix may move, and its
    // comment on a closed incident that held them all whose fix the run lacks (#3873). A job naming none is held so by the
    // fault its log names (#4902), and never without one, nor is one with a red step its tests do not account for (the
    // fast job's lint, say), which a closed incident never held. A runner shut down or lost is no fault a fix can have ended (#5449, #5650).
    let heldLines = [];
    if (own.length === 0) heldLines = fault === RUNNER_SHUTDOWN || fault === RUNNER_LOST ? [] : faultLines({ name: job.name, fault });
    else if (unnamed?.length === 0) heldLines = own.map(testName);
    const olderThanFix = heldLines.length === 0 ? undefined : [`Failed at ${sha} ([run](${runUrl})), a commit older than @FIX@, the fix that closed this incident: the run did not have the fix, and this incident held ${own.length === 0 ? 'the fault the job\'s log names' : 'each of the job\'s failing tests'}, so it stays closed and no new one is opened (#3873, #4902).`, '', ...evidence].join('\n');
    incident.push({ name: job.name, url, step, line, tests, fault, title, comment, heldLines, olderThanFix });
  }
  if (incident.length > 0) out.push({ ...incidentTicket({ jobs: incident, sha, runUrl }), sha, runUrl, jobs: incident });
  return out;
}

/** The number of the newest CI incident closed as completed that holds each of `heldLines`, the failing tests a job names
 * (#3873) or the fault its log does (#4902), or undefined; a job that names neither is held by none. Its body is looked in
 * first, then, when that does not hold them all, what later runs wrote on it (`commentsOf`, #4953). */
export function closedIncident(heldLines, issues, commentsOf) {
  if (!heldLines?.length) return undefined;
  const holds = text => heldLines.every(line => text.includes(line));
  return newestClosed(issues, INCIDENT_TITLE, issue => holds(String(issue.body ?? '')) || holds(`${issue.body ?? ''}\n${commentsOf(issue)}`));
}

/** The number of the newest issue closed as completed that holds `title` (any issue without one), by its own title or its
 * "## Also records" list, and that `holds` says yes to; undefined when none. `holds` is asked newest first, and of none past the first yes. */
function newestClosed(issues, title, holds = () => true) {
  const fixed = issues.filter(issue => issue.state === 'closed' && issue.state_reason === 'completed'
    && (title === undefined || issue.title === title || alsoRecords(issue.body).includes(title)));
  fixed.sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at) || b.number - a.number);
  return fixed.find(holds)?.number;
}

/** The number of the newest issue closed as completed that holds `title`, by its own title or its "## Also records"
 * list, or else each of `tests` (`holdsTests`), or undefined. A close as a duplicate or as not planned is no fix, so a run is never compared with it. */
export const closedTicket = (title, issues, tests = []) => newestClosed(issues, title)
  ?? (tests.length > 0 ? newestClosed(issues, undefined, issue => holdsTests(issue, tests)) : undefined);

// A pull request merged by the queue closes its issue with no commit on the close; its squash commit's "referenced" event
// comes a second or two before it when GitHub writes one, and the pull request itself merged as long before (#3499: #3484
// had no such event). A commit or a pull request earlier than this is no fix of the close.
const FIX_WINDOW_MS = 60 * 1000;
/** Whether a `closed` event is a close as completed. GitHub's events list writes `not_planned` and `duplicate` on the close
 * itself, and no reason (null) on a completed one: of the 8 completed closes and 5 not-planned ones read on 2026-12-13,
 * every completed close said null (#2927). `completed` written out is taken too. */
const completedClose = event => event.state_reason == null || event.state_reason === 'completed';
/** The time of an issue's last close, from its events (oldest first), when that close was as completed; else undefined. */
const completedCloseAt = events => {
  const close = events.findLast(event => event.event === 'closed');
  return close && completedClose(close) ? Date.parse(close.created_at) : undefined;
};
/** Whether something at `time` came within the window before a close at `at`. */
const justBefore = (time, at) => time <= at && at - time <= FIX_WINDOW_MS;
/** The commit that closed an issue, read from its events (oldest first): the last close's own commit, or the commit that
 * referenced the issue within a minute before it; undefined for a close no commit made, such as a person's, and for a last
 * close that was not as completed (a reopen and a close as not planned since the list was read). */
export function fixCommit(events) {
  const at = completedCloseAt(events);
  if (at === undefined) return undefined;
  const close = events.findLast(event => event.event === 'closed');
  if (close.commit_id) return close.commit_id;
  return events.findLast(event => event.event === 'referenced' && event.commit_id && justBefore(Date.parse(event.created_at), at))?.commit_id;
}

/** The pull requests that may have closed an issue with no commit on its close, newest merge first: a merge-queue close
 * carries no commit and no "referenced" event of the squash (#3484, closed by #3487's b644505, #3499), so the issue's
 * timeline (`issues/<n>/timeline`) is read for the pull requests of this repository that mention it and merged within
 * a minute before its last close, as completed. Their merge commits are the fix. */
export function fixPulls(events, timeline, repository) {
  const at = completedCloseAt(events);
  if (at === undefined) return [];
  const merged = timeline.map(event => event.event === 'cross-referenced' ? event.source?.issue : undefined)
    .filter(issue => issue?.pull_request?.merged_at && issue.repository?.full_name === repository)
    .map(issue => ({ number: issue.number, merged: Date.parse(issue.pull_request.merged_at) }))
    .filter(({ merged }) => justBefore(merged, at));
  merged.sort((a, b) => b.merged - a.merged);
  return [...new Set(merged.map(pull => pull.number))];
}

/** The last close of an issue and who closed it (GraphQL, #3513). */
export const CLOSER_QUERY = 'query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { issue(number: $number) { timelineItems(itemTypes: CLOSED_EVENT, last: 1) { nodes { ... on ClosedEvent { createdAt stateReason closer { __typename ... on PullRequest { number mergeCommit { oid } } ... on Commit { oid } } } } } } } }';

/** The fix of an issue's last close from `CLOSER_QUERY`'s answer: `{ fix }`, the merge commit of the merged pull request
 * or the commit that closed it as completed, and no fix for a close no pull request or commit made (a person's) or one not
 * as completed; undefined when the answer could not be read, so the REST paths are tried. */
export function closerFix(answer) {
  const nodes = answer?.data?.repository?.issue?.timelineItems?.nodes;
  if (answer?.errors?.length || !Array.isArray(nodes)) return undefined;
  const close = nodes.at(-1);
  if (!close || (close.stateReason != null && close.stateReason !== 'COMPLETED')) return { fix: undefined };
  const closer = close.closer;
  if (closer?.__typename === 'PullRequest') return { fix: closer.mergeCommit?.oid ?? undefined };
  if (closer?.__typename === 'Commit') return { fix: closer.oid ?? undefined };
  return { fix: undefined };
}

/** Does a run lack the fix? GitHub's compare of the fix with the run's commit (`compare/<fix>...<sha>`) says `behind` when
 * the run's commit is an ancestor of the fix. Any other status, or none, is no fix the run lacks. */
export const lacksFix = status => status === 'behind';
/** Does `main` hold the fix? GitHub's compare of the fix with `main` (`compare/<fix>...main`) says `ahead` or `identical`.
 * A fix read from a branch's commit that descends from the run's commit and mentioned the ticket as a person closed it is
 * `behind` the run on `compare/<fix>...<sha>` too, so `behind` alone is no proof (#2927). */
export const onMain = status => status === 'ahead' || status === 'identical';


/** Files each ticket (`tickets`' items) on GitHub through `gh api` alone: a comment on the open ticket that holds its title,
 * or, for a test's ticket, on the newest closed one whose fix `main` holds and the run lacks, or on the open findings
 * ticket that names the test's file (#4592); otherwise a new ticket. A failure that could not be filed is a warning, and `failed` is true. */
export function fileTickets({ repository, sha, items, gh, log = console.log }) {
  const notPullRequest = issue => !issue.pull_request;
  const open = pages(gh, `repos/${repository}/issues?labels=priority:p0&state=open`).filter(notPullRequest);
  let closed;
  const closedList = () => {
    if (closed) return closed;
    try {
      closed = pages(gh, `repos/${repository}/issues?labels=priority:p0&state=closed&sort=updated&direction=desc`).filter(notPullRequest);
    } catch (error) {
      log(`::warning::could not read the closed p0 issues (${firstLineOf(error)}); each failure is filed as if none were closed`);
      closed = [];
    }
    return closed;
  };
  /** An issue's comments; none, with a warning that says what is read `instead`, when they cannot be read. */
  const commentsOn = (number, instead) => {
    try { return pages(gh, `repos/${repository}/issues/${number}/comments`); }
    catch (error) { log(`::warning::could not read the comments of #${number} (${firstLineOf(error)}); ${instead}`); return []; }
  };
  let findings;
  /** Each open findings ticket with what its unticked lines and their briefs say. The mark is text any reporter can write,
   * so its `area:` label is asked for too (#3185). What cannot be read names nothing, so its failures open their tickets. */
  const findingsTickets = () => {
    if (findings) return findings;
    try {
      findings = pages(gh, `repos/${repository}/issues?state=open`)
        .filter(issue => notPullRequest(issue) && String(issue.body ?? '').includes(TICKET) && labelNames(issue).some(label => label.startsWith('area:')))
        .map(({ number, body }) => ({ number, says: untickedFindings(body, commentsOn(number, 'only its lines are read for a failing test\'s file')) }));
    } catch (error) {
      log(`::warning::could not read the open findings tickets (${firstLineOf(error)}); each failure is filed as if none named it`);
      findings = [];
    }
    return findings;
  };
  let committedAt;
  /** When the run's commit was made; NaN, which no close is after, when it cannot be read. */
  const runCommittedAt = () => {
    if (committedAt !== undefined) return committedAt;
    try { committedAt = Date.parse(JSON.parse(gh(['api', `repos/${repository}/git/commits/${sha}`])).committer.date); }
    catch (error) { log(`::warning::could not read when ${sha} was committed (${firstLineOf(error)}); a closed incident is looked in by its body alone`); committedAt = NaN; }
    return committedAt;
  };
  const runsComments = new Map();
  /** What later runs wrote on a closed incident (#4953): the workflow's own comments alone, so nobody else's holds a failure
   * back. One closed before the run's commit has its fix in the run, so it is not asked for, and what cannot be read holds nothing. */
  const runsWroteOn = ({ number, closed_at }) => {
    if (!(Date.parse(closed_at) >= runCommittedAt())) return '';
    if (!runsComments.has(number)) runsComments.set(number, commentsOn(number, 'only its body is read for what it held').filter(comment => comment.user?.login === RECORDER_LOGIN).map(comment => comment.body ?? '').join('\n'));
    return runsComments.get(number);
  };
  const status = path => { try { return JSON.parse(gh(['api', path])).status; } catch { return undefined; } };
  const post = (path, data) => write(gh, 'POST', path, data);
  /** The fix of a closed ticket read over REST alone: its last close's commit, or one referenced just before it, else the
   * pull request merged as it closed whose body closes it (#3499). A body is read as it is now, so this is the fallback
   * for when GraphQL cannot say who closed it (#3513). */
  const restFix = (held, title) => {
    let events;
    try { events = pages(gh, `repos/${repository}/issues/${held}/events`, 20); }
    catch (error) { log(`::warning::could not read the events of #${held} (${firstLineOf(error)}); ${title} is filed as if it had no fix`); return undefined; }
    const fix = fixCommit(events);
    if (fix) return fix;
    // A merge-queue close names no commit: the pull request merged as it closed is the fix (#3499).
    let pulls = [];
    try { pulls = fixPulls(events, pages(gh, `repos/${repository}/issues/${held}/timeline`, 20), repository); }
    catch (error) { log(`::warning::could not read the timeline of #${held} (${firstLineOf(error)}); ${title} is filed as if it had no fix`); }
    for (const pull of pulls) {
      try {
        const read = JSON.parse(gh(['api', `repos/${repository}/pulls/${pull}`]));
        if (closedBy(read.body, repository).has(String(held))) return read.merge_commit_sha;
      }
      catch (error) { log(`::warning::could not read pull request #${pull} that closed #${held} (${firstLineOf(error)})`); }
    }
    return undefined;
  };
  /** The fix of the closed ticket `held`: who closed it (#3513), or, only when GraphQL cannot be read, the REST paths. */
  const fixOf = (held, title) => {
    let closer;
    const [owner, name] = repository.split('/');
    try { closer = closerFix(JSON.parse(gh(['api', 'graphql', '-f', `query=${CLOSER_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${held}`]))); }
    catch (error) { log(`::warning::could not read who closed #${held} from GraphQL (${firstLineOf(error)}); its fix is read from its events`); }
    return closer ? closer.fix : restFix(held, title);
  };
  /** Whether the run lacks the fix and `main` holds it (#3033, #2927). */
  const runLacksFix = fix => Boolean(fix) && lacksFix(status(`repos/${repository}/compare/${fix}...${sha}`)) && onMain(status(`repos/${repository}/compare/${fix}...main`));
  let failed = false;
  /** The CI incident (#3598): each job whose own ticket from before is open comments there. Each open incident that
   * holds a job gets that job's evidence. The jobs none holds are added to the newest open incident nobody is building,
   * read again just before the write so a claim or an edit since the list was read is kept; failing that, they open an
   * incident of their own, so a job that fails while an incident is built always has a ticket that holds it. */
  const fileIncident = item => {
    const { sha: at, runUrl: url } = item;
    const comment = (number, bodies) => {
      for (const body of bodies) {
        try { log(post(`repos/${repository}/issues/${number}/comments`, { body }).html_url); }
        catch (error) { log(`::warning::could not comment on #${number} for the CI incident: ${firstLineOf(error)}`); failed = true; return false; }
      }
      return true;
    };
    const read = number => { try { return JSON.parse(gh(['api', `repos/${repository}/issues/${number}`])); } catch (error) { log(`::warning::could not read #${number} again: ${firstLineOf(error)}`); return undefined; } };
    const labelsOf = issue => (issue.labels ?? []).map(label => label.name ?? label);
    const building = issue => labelsOf(issue).includes('building');
    // An incident's labels written whole, one label swapped for another: `ready-for-agent` only once its evidence is on it.
    const swap = (labels, from, to) => labels.map(label => label === from ? to : label);
    const relabel = (number, labels) => write(gh, 'PUT', `repos/${repository}/issues/${number}/labels`, { labels });
    const markReady = (number, labels, why) => {
      try { relabel(number, swap(labels, 'needs-info', 'ready-for-agent')); }
      catch (error) { log(`::warning::could not mark #${number} ready ${why}: ${firstLineOf(error)}`); failed = true; }
    };
    let rest = [];
    for (const job of item.jobs) {
      const own = recordingIssue(job.title, open);
      if (own === undefined) { rest.push(job); continue; }
      try { log(post(`repos/${repository}/issues/${own}/comments`, { body: job.comment }).html_url); }
      catch (error) { log(`::warning::could not comment on #${own} for ${job.title}: ${firstLineOf(error)}`); failed = true; }
    }
    if (rest.length === 0) return;
    // The open incidents as they are now, oldest first: one closed since the list was read holds nothing.
    const incidents = open.filter(issue => issue.title === INCIDENT_TITLE || alsoRecords(issue.body).includes(INCIDENT_TITLE))
      .sort((a, b) => a.number - b.number).map(issue => read(issue.number) ?? issue).filter(issue => issue.state !== 'closed');
    for (const incident of incidents) {
      const held = rest.filter(job => holdsJob(incident.body, job.name));
      if (held.length === 0) continue;
      // An incident left `needs-info` by a run whose evidence or label write failed is ready once this run's is on it (#3640).
      if (comment(incident.number, incidentComments({ jobs: held, sha: at, runUrl: url })) && labelsOf(incident).includes('needs-info') && !building(incident))
        markReady(incident.number, labelsOf(incident), 'once its jobs\' evidence was on it again');
      rest = rest.filter(job => !held.includes(job));
    }
    if (rest.length === 0) return;
    // A job whose failing tests, or whose log's fault, a closed incident held, on a run older than the fix that closed
    // it, failed for the fault already fixed: it comments there, as a test's run does on its ticket (#3033, #3873). A
    // comment that fails leaves it in the incident, so the failure is still recorded. An open incident that holds the
    // job takes it first, above.
    const unheld = [];
    for (const job of rest) {
      const heldBy = closedIncident(job.heldLines, closedList(), runsWroteOn);
      const fix = heldBy === undefined ? undefined : fixOf(heldBy, INCIDENT_TITLE);
      if (!runLacksFix(fix)) { unheld.push(job); continue; }
      try { log(post(`repos/${repository}/issues/${heldBy}/comments`, { body: job.olderThanFix.replaceAll('@FIX@', fix) }).html_url); }
      catch (error) { log(`::warning::could not comment on #${heldBy} for ${job.name} (${firstLineOf(error)}); it stays in the incident`); unheld.push(job); }
    }
    rest = unheld;
    if (rest.length === 0) return;
    // The body is written as read just before: GitHub's REST has no conditional write, so an edit or a claim in the
    // second between the read and the write is the one window left (#3610's review); a claim before the read is kept.
    const target = incidents.findLast(issue => !building(issue));
    let seenBuilding = incidents.findLast(building)?.number;
    if (target) {
      const now = read(target.number);
      if (now && now.state !== 'closed' && building(now)) seenBuilding = now.number;
      if (now && now.state !== 'closed' && !building(now)) {
        // A ready incident waits as `needs-info` from before its new checks are written until their evidence is on it, so
        // a comment that fails leaves no ready ticket with checks and no failing tests behind them (#3640).
        const labels = labelsOf(now);
        const ready = labels.includes('ready-for-agent');
        const waiting = ready ? swap(labels, 'ready-for-agent', 'needs-info') : labels;
        let marked = !ready;
        let written = false;
        if (ready) {
          try { relabel(target.number, waiting); marked = true; }
          catch (error) { log(`::warning::could not mark #${target.number} needs-info before adding ${rest.length} jobs to its checks (${firstLineOf(error)}); they open an incident of their own`); }
        }
        if (marked) {
          try { write(gh, 'PATCH', `repos/${repository}/issues/${target.number}`, { body: withChecks(now.body, rest, at, url) }); written = true; }
          catch (error) {
            log(`::warning::could not add ${rest.length} jobs to the checks of #${target.number} (${firstLineOf(error)}); they open an incident of their own`);
            if (ready) markReady(target.number, waiting, 'again');
          }
        }
        if (written) {
          if (comment(target.number, incidentComments({ jobs: rest, sha: at, runUrl: url, added: rest })) && waiting.includes('needs-info'))
            markReady(target.number, waiting, 'once its new jobs\' evidence was on it');
          return;
        }
      }
    }
    const ticket = incidentTicket({ jobs: rest, sha: at, runUrl: url, after: seenBuilding });
    // An incident whose failing tests go in comments is ready for a session only once they are all on it: until then it
    // waits as `needs-info` (#3610's review).
    const whole = ticket.comments.length === 0;
    let opened;
    try { opened = post(`repos/${repository}/issues`, { title: INCIDENT_TITLE, body: ticket.body, labels: whole ? INCIDENT_LABELS : INCIDENT_LABELS.map(label => label === 'ready-for-agent' ? 'needs-info' : label) }); log(opened.html_url); }
    catch (error) { log(`::warning::could not open the CI incident: ${firstLineOf(error)}`); failed = true; return; }
    if (whole || !comment(opened.number, ticket.comments)) return;
    try { write(gh, 'PUT', `repos/${repository}/issues/${opened.number}/labels`, { labels: INCIDENT_LABELS }); }
    catch (error) { log(`::warning::could not mark #${opened.number} ready once its failing tests were on it: ${firstLineOf(error)}`); failed = true; }
  };
  for (const item of items) {
    if (item.jobs) { fileIncident(item); continue; }
    const number = recordingIssue(item.title, open) ?? open.find(issue => holdsTests(issue, item.tests))?.number;
    if (number !== undefined) {
      try { log(post(`repos/${repository}/issues/${number}/comments`, { body: item.comment }).html_url); }
      catch (error) { log(`::warning::could not comment on #${number} for ${item.title}: ${firstLineOf(error)}`); failed = true; }
      continue;
    }
    // A test's run older than the fix that closed its ticket failed for the fault already fixed (#3033).
    const held = item.olderThanFix === undefined ? undefined : closedTicket(item.title, closedList(), item.tests);
    if (held !== undefined) {
      const fix = fixOf(held, item.title);
      if (runLacksFix(fix)) {
        try { log(post(`repos/${repository}/issues/${held}/comments`, { body: item.olderThanFix.replaceAll('@FIX@', fix) }).html_url); continue; }
        catch (error) { log(`::warning::could not comment on #${held} for ${item.title} (${firstLineOf(error)}); a ticket is opened instead`); }
      }
    }
    const named = item.files && findingsTickets().find(({ says }) => says.some(text => namesFiles(text, item.files)))?.number;
    if (named !== undefined) {
      try { log(post(`repos/${repository}/issues/${named}/comments`, { body: item.onFinding }).html_url); continue; }
      catch (error) { log(`::warning::could not comment on #${named} for ${item.title} (${firstLineOf(error)}); a ticket is opened instead`); }
    }
    try { log(post(`repos/${repository}/issues`, { title: item.title, body: item.body, labels: TICKET_LABELS }).html_url); }
    catch (error) { log(`::warning::could not open an issue for ${item.title}: ${firstLineOf(error)}`); failed = true; }
  }
  return { failed };
}

/** The fast job's reports under the folder (`fast-tests/`, #3633), or another job's of the same shape; one it did not write, or an unreadable one, is none. */
function readFast(folder, from = 'fast-tests') {
  const parse = text => { try { return JSON.parse(text); } catch { return undefined; } };
  const read = file => (existsSync(join(folder, from, file)) ? readFileSync(join(folder, from, file), 'utf8') : undefined);
  return {
    components: parse(read('components.json')),
    // A line that does not read (one cut short) is left out, never the lines beside it.
    node: (read('node-failures.jsonl') ?? '').split('\n').filter(Boolean).map(parse).filter(Boolean),
    steps: parse(read('steps.json')),
    // What the components step still ran when it was stopped at its limit (#3690); a list that does not read is none.
    unfinished: [parse(read('components-unfinished.json'))].flat().filter(item => typeof item?.file === 'string'),
  };
}

/** The reports of each failed shard of the node tests (`node-tests-<shard>/`, #4182), by its job's name. */
const readNodes = folder => Object.fromEntries((existsSync(folder) ? readdirSync(folder).sort() : [])
  .flatMap(entry => { const shard = entry.match(/^node-tests-(.+)$/)?.[1]; return shard ? [[`node (${shard})`, readFast(folder, entry)]] : []; }));

/** Every shard's report under the folder; a shard that wrote none, or an unreadable one, is left out. */
function readShards(folder) {
  const shards = [];
  for (const entry of existsSync(folder) ? readdirSync(folder).sort() : []) {
    const shard = entry.match(/^browser-times-(.+)$/)?.[1];
    const file = join(folder, entry, 'times.json');
    if (!shard || !existsSync(file)) continue;
    try { shards.push({ shard, report: JSON.parse(readFileSync(file, 'utf8')) }); } catch { /* an unreadable report is no report */ }
  }
  return shards;
}

const readJsonLines = file => existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const filing = process.argv[2] === 'file';
  const [jobsFile, folder, sha, runUrl] = process.argv.slice(filing ? 3 : 2);
  const repository = process.env.GITHUB_REPOSITORY;
  const faultIn = filing ? logFaults({ repository, gh: realGh }) : undefined;
  const items = tickets({ jobs: readJsonLines(jobsFile), shards: readShards(folder), fast: readFast(folder), nodes: readNodes(folder), sha, runUrl, faultIn });
  if (!filing) for (const item of items) console.log(JSON.stringify(item));
  else if (items.length === 0) console.log('No failure to file.');
  else if (fileTickets({ repository, sha, items, gh: realGh }).failed) process.exit(1);
}
