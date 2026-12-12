import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { alsoRecords, recordingIssue } from './flaky-record.mjs';

// `Full suite after merge` (.github/workflows/full-suite.yml, #2800, decision 0175, ADR 0055) runs the whole suite after
// the merge and blocks nothing, so each of its failures becomes a ticket by itself: one `priority:p0`, `ready-for-agent`
// issue per failing browser test, and one per failing job whose failure names no test (an install area, the cloud walk,
// a shard that never reached its tests). A test that failed and then passed on its retry is not here: flaky-record files
// it in its `flaky` issue (#1220). A test or job whose ticket is still open gets a comment instead of a second ticket,
// found by its title as flaky-record finds a flaky test's issue (`recordingIssue`, its "## Also records" list included).
// A run on a commit older than the fix that closed the title's ticket failed for the fault already fixed (#3033: a run on
// 4de5e86 ended after #3015 closed #3007 and opened #3033 for it), so it comments on that closed ticket and opens none.
// Usage: node scripts/full-suite-tickets.mjs <jobs jsonl> <folder of browser-times-<shard>/times.json> <sha> <run url>
// Prints one line of JSON per ticket: { title, body, comment }.
//        node scripts/full-suite-tickets.mjs --issue <open issues jsonl> <title>
// Prints the number of the open issue that holds the title, or nothing.
//        node scripts/full-suite-tickets.mjs --closed <closed issues jsonl> <title>
// Prints the number of the newest issue closed as completed that holds the title, or nothing.
//        node scripts/full-suite-tickets.mjs --fix <issue events json>
// Prints the commit that closed the issue, or nothing.
//        node scripts/full-suite-tickets.mjs --lacks <status of GitHub's compare of the fix with the run's commit>
// Exits 0 when the run's commit lacks the fix, 1 when it holds it or the status is unknown.

const ansi = /\u001b\[[0-9;]*m/g;
const firstLine = message => (message ?? '').replace(ansi, '').split('\n').map(line => line.trim()).find(Boolean) ?? 'no error message';
const quote = text => `\`${text.replaceAll('`', "'")}\``;

// The jobs whose failure is no ticket of its own: `check` only reads the others, this ticket job and flaky-record judge
// nothing, the image cache warm-up never fails a run, and the navigation budgets keep their own `budget-regression`
// issue (#1223).
const QUIET = new Set(['check', 'tickets', 'flaky-record', 'supabase-images', 'budgets']);
// Past this many failing tests in one run the cause is rarely each test's own (a stack that did not start, a broken
// build): each failing job gets one ticket that lists its tests, so one fault opens no wall of tickets.
export const TEST_TICKET_LIMIT = 10;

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
        tests.push({ shard, name: [suite.file, ...here, spec.title].join(' › '), where: `tests/${suite.file}:${spec.line}`, failure: firstLine(failed?.error?.message) });
      }
      for (const child of suite.suites ?? []) walk(child, here);
    };
    for (const suite of report.suites ?? []) walk(suite, []);
  }
  return tests;
}

/** The shard a job ran, when it is a browser shard (`integration (3)` ran `browser-times-3`). */
const shardOf = name => name.match(/^integration \((\d+)\)$/)?.[1];

/** A ticket's title: GitHub refuses one over 256 characters, so a longer one is cut the same way on every run. */
export function ticketTitle(what) {
  const title = `Full suite after merge fails: ${what}`;
  return title.length > 256 ? `${title.slice(0, 255)}…` : title;
}

/** The Hermes charter every ticket carries (docs/agents/issue-tracker.md), with its Home line as the writer fills it. */
export const charterWith = home => [
  '## Hermes charter',
  '',
  'Every gtmworks ticket carries these lines, and they are part of its acceptance list.',
  '',
  `- [ ] **Home.** ${home}`,
  '- [ ] Nothing in the change is a second copy of something Hermes already has, and gtmworks stores nothing that Hermes keeps.',
  '- [ ] Hermes\'s own code and image are not changed: no patch, no fork. The Engine stays the pinned release as published.',
  '- [ ] Anything met on the way that Hermes lacks and that is not about people (who they are, their Role, what they may see, who wrote, who approved) is not built here: it is written on this issue for Omar.',
  '',
  'The pull request is opened only when every line of this ticket\'s acceptance list, these four included, is ticked in the pull request\'s body with where it was proved (a test, a file and line, a screenshot).',
].join('\n');

export const charter = charterWith('The fault is in gtmworks\'s own code or test, named above; the session that fixes it writes here which of the four answers its fix is ("Hermes has it: …" · "New work of Agents: built in gtmworks\'s plugin, beside Hermes\'s code" · "About people: …" · "A removal") before it starts.');

function ticket({ title, what, detail, sha, runUrl, lines }) {
  const body = [
    `${what} failed in \`Full suite after merge\` on \`main\` at ${sha} ([run](${runUrl})). That workflow runs the whole suite after each merge and blocks nothing (decision 0175, ADR 0055, #2800), so this ticket is how its failure reaches a fix. Each later run where it fails again adds a comment below.`,
    '',
    ...lines,
    '',
    '## Acceptance',
    '',
    `- [ ] ${detail} passes again on \`main\`: the fault is fixed at its cause, never by skipping, quarantining or weakening the test.`,
    '- [ ] A test proves the fix where the fault was not the test\'s own.',
    '',
    charter,
  ].join('\n');
  const comment = [`Failed again at ${sha} ([run](${runUrl})):`, '', ...lines].join('\n');
  // The fix's commit is known only once the closed ticket's events are read, so the workflow puts it in place of @FIX@.
  const olderThanFix = [`Failed at ${sha} ([run](${runUrl})), a commit older than @FIX@, the fix that closed this ticket: the run did not have the fix, so this ticket stays closed and no new one is opened (#3033).`, '', ...lines].join('\n');
  return { title, body, comment, olderThanFix };
}

/** The tickets a run's failures open or comment on: a failing test each, and a failing job each whose failure names no
 * test; past the limit, one per failing job, listing its tests. */
export function tickets({ jobs, shards, sha, runUrl }) {
  const failed = jobs.map(job => ({ ...job, name: jobName(job.name) }))
    .filter(job => (job.conclusion === 'failure' || job.conclusion === 'timed_out') && !QUIET.has(job.name));
  const tests = failingTests(shards);
  const testsOf = job => tests.filter(test => test.shard === shardOf(job.name));
  const out = [];
  const perTest = tests.length <= TEST_TICKET_LIMIT;
  if (perTest) {
    for (const test of tests) {
      out.push(ticket({
        title: ticketTitle(test.name), what: `The browser test \`${test.where}\``, detail: 'The test', sha, runUrl,
        lines: [`- \`${test.name}\`, shard ${test.shard}: ${quote(test.failure)}`],
      }));
    }
  }
  for (const job of failed) {
    const own = testsOf(job);
    if (perTest && own.length > 0) continue;
    const lines = [`- [${job.name}](${job.html_url ?? runUrl}): ${job.conclusion === 'timed_out' ? 'timed out' : 'failed'}${own.length > 0 ? `, ${own.length} tests failed:` : ', and named no failing test.'}`];
    for (const test of own) lines.push(`  - \`${test.name}\` (\`${test.where}\`): ${quote(test.failure)}`);
    out.push(ticket({ title: ticketTitle(`job ${job.name}`), what: `The job \`${job.name}\``, detail: 'The job', sha, runUrl, lines }));
  }
  return out;
}

/** The number of the newest issue closed as completed that holds `title`, by its own title or its "## Also records"
 * list, or undefined. A close as a duplicate or as not planned is no fix, so a run is never compared with it. */
export function closedTicket(title, issues) {
  const fixed = issues.filter(issue => issue.state === 'closed' && issue.state_reason === 'completed'
    && (issue.title === title || alsoRecords(issue.body).includes(title)));
  fixed.sort((a, b) => Date.parse(b.closed_at) - Date.parse(a.closed_at) || b.number - a.number);
  return fixed[0]?.number;
}

// A pull request merged by the queue closes its issue with no commit on the close; its squash commit's "referenced" event
// comes a second or two before it. A commit that referenced the issue earlier than this is no fix of the close.
const FIX_WINDOW_MS = 60 * 1000;
/** The commit that closed an issue, read from its events (oldest first): the last close's own commit, or the commit that
 * referenced the issue within a minute before it; undefined for a close no commit made, such as a person's. */
export function fixCommit(events) {
  const close = events.findLast(event => event.event === 'closed');
  if (!close) return undefined;
  if (close.commit_id) return close.commit_id;
  const at = Date.parse(close.created_at);
  return events.findLast(event => event.event === 'referenced' && event.commit_id
    && Date.parse(event.created_at) <= at && at - Date.parse(event.created_at) <= FIX_WINDOW_MS)?.commit_id;
}

/** Does a run lack the fix? GitHub's compare of the fix with the run's commit says `behind` when the run's commit is an
 * older commit of `main`. `diverged` means the commit read as the fix is not on `main` (a branch's commit that mentioned
 * the ticket as a person closed it), so it is no fix to wait for, and the run files its failure as before. */
export const lacksFix = status => status === 'behind';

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
  if (process.argv[2] === '--issue') {
    const [, , , openFile, title] = process.argv;
    const number = recordingIssue(title, readJsonLines(openFile));
    if (number !== undefined) console.log(number);
  } else if (process.argv[2] === '--closed') {
    const [, , , closedFile, title] = process.argv;
    const number = closedTicket(title, readJsonLines(closedFile));
    if (number !== undefined) console.log(number);
  } else if (process.argv[2] === '--fix') {
    const commit = fixCommit(JSON.parse(readFileSync(process.argv[3], 'utf8')));
    if (commit) console.log(commit);
  } else if (process.argv[2] === '--lacks') {
    process.exit(lacksFix(process.argv[3]) ? 0 : 1);
  } else {
    const [jobsFile, folder, sha, runUrl] = process.argv.slice(2);
    for (const item of tickets({ jobs: readJsonLines(jobsFile), shards: readShards(folder), sha, runUrl })) console.log(JSON.stringify(item));
  }
}
