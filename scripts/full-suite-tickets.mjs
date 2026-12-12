import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { recordingIssue } from './flaky-record.mjs';

// `Full suite after merge` (.github/workflows/full-suite.yml, #2800, decision 0175, ADR 0055) runs the whole suite after
// the merge and blocks nothing, so each of its failures becomes a ticket by itself: one `priority:p0`, `ready-for-agent`
// issue per failing browser test, and one per failing job whose failure names no test (an install area, the cloud walk,
// a shard that never reached its tests). A test that failed and then passed on its retry is not here: flaky-record files
// it in its `flaky` issue (#1220). A test or job whose ticket is still open gets a comment instead of a second ticket,
// found by its title as flaky-record finds a flaky test's issue (`recordingIssue`, its "## Also records" list included).
// Usage: node scripts/full-suite-tickets.mjs <jobs jsonl> <folder of browser-times-<shard>/times.json> <sha> <run url>
// Prints one line of JSON per ticket: { title, body, comment }.
//        node scripts/full-suite-tickets.mjs --issue <open issues jsonl> <title>
// Prints the number of the open issue that holds the title, or nothing.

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
  return { title, body, comment };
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
  } else {
    const [jobsFile, folder, sha, runUrl] = process.argv.slice(2);
    for (const item of tickets({ jobs: readJsonLines(jobsFile), shards: readShards(folder), sha, runUrl })) console.log(JSON.stringify(item));
  }
}
