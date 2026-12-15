import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { alsoRecords, recordingIssue } from './flaky-record.mjs';
import { firstLineOf, pages, post as write, realGh } from './gh-rest.mjs';

// `Full suite after merge` (.github/workflows/full-suite.yml, #2800, decision 0175, ADR 0055) runs the whole suite after
// the merge and blocks nothing, so each of its failures becomes a ticket by itself: one `priority:p0`, `ready-for-agent`
// issue per failing browser test, and one per failing job whose failure names no test (an install area, the cloud walk,
// a shard that never reached its tests). A test that failed and then passed on its retry is not here: flaky-record files
// it in its `flaky` issue (#1220). A test or job whose ticket is still open gets a comment instead of a second ticket,
// found by its title as flaky-record finds a flaky test's issue (`recordingIssue`, its "## Also records" list included).
// A run on a commit older than the fix that closed a test's ticket failed for the fault already fixed (#3033: a run on
// 4de5e86 ended after #3015 closed #3007 and opened #3033 for it), so it comments on that closed ticket and opens none.
// Who closed the ticket is read from GraphQL, the `closer` of its last close: a merged pull request's merge commit, or a
// commit, is the fix, and a close with no closer (a person's) has none (#3513). REST cannot tell a merge-queue close from a
// person's, and a pull request's body read now may have been edited since its merge to close the ticket, so the REST
// paths are only for when GraphQL cannot be read: the close's own commit or a commit referenced just before it, then the
// pull request merged as it closed whose body closes the ticket (#3499).
// Only a test's ticket is held back so: a job's title names the job, not the fault, so a new fault of the same job is a
// new ticket. The fix is the commit of the ticket's last close, a completed one, and only a fix `main` holds counts; a
// comment there that fails opens the ticket after all, so the failure is never left unrecorded (#2927).
// Usage: node scripts/full-suite-tickets.mjs <jobs jsonl> <folder of browser-times-<shard>/times.json> <sha> <run url>
//          prints one line of JSON per ticket: { title, body, comment, olderThanFix? }
//        node scripts/full-suite-tickets.mjs file <jobs jsonl> <folder of browser-times-<shard>/times.json> <sha> <run url>
//          (the `tickets` job) files each ticket: a comment on its open ticket, on the closed one whose fix the run lacks,
//          or a new ticket; exits 1 when one could not be filed. Needs GH_TOKEN and GITHUB_REPOSITORY; calls `gh api` alone.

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
/** A ticket's labels: a category and a state, as every issue carries (docs/agents/triage-labels.md), and its priority. */
export const TICKET_LABELS = ['bug', 'priority:p0', 'ready-for-agent'];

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

function ticket({ title, what, detail, sha, runUrl, lines, perTest }) {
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
  if (!perTest) return { title, body, comment };
  // The fix's commit is known only once the closed ticket's events are read, so the filing puts it in place of @FIX@.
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
        title: ticketTitle(test.name), what: `The browser test \`${test.where}\``, detail: 'The test', sha, runUrl, perTest: true,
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

/** Whether a pull request's body in `repository` closes its issue with one of GitHub's closing keywords (`Closes #3484`,
 * `fixes owner/repo#3484` naming this repository): a pull request that only mentions the ticket, or closes another
 * repository's issue of that number, and merged as a person closed it is no fix (#3509's review). */
export function closesIssue(body, number, repository) {
  const keyword = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+([\w.-]+\/[\w.-]+)?#(\d+)\b/gi;
  return [...String(body ?? '').matchAll(keyword)].some(([, repo, issue]) => Number(issue) === Number(number)
    && (repo === undefined || repo.toLowerCase() === String(repository).toLowerCase()));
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
 * or, for a test's ticket, on the newest closed one whose fix `main` holds and the run lacks; otherwise a new ticket. A
 * failure that could not be filed is a warning, and `failed` is true. */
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
        if (closesIssue(read.body, held, repository)) return read.merge_commit_sha;
      }
      catch (error) { log(`::warning::could not read pull request #${pull} that closed #${held} (${firstLineOf(error)})`); }
    }
    return undefined;
  };
  let failed = false;
  for (const item of items) {
    const number = recordingIssue(item.title, open);
    if (number !== undefined) {
      try { log(post(`repos/${repository}/issues/${number}/comments`, { body: item.comment }).html_url); }
      catch (error) { log(`::warning::could not comment on #${number} for ${item.title}: ${firstLineOf(error)}`); failed = true; }
      continue;
    }
    // A test's run older than the fix that closed its ticket failed for the fault already fixed (#3033).
    const held = item.olderThanFix === undefined ? undefined : closedTicket(item.title, closedList());
    if (held !== undefined) {
      // Who closed the ticket names its fix (#3513); only when GraphQL cannot be read are the REST paths tried.
      let closer;
      const [owner, name] = repository.split('/');
      try { closer = closerFix(JSON.parse(gh(['api', 'graphql', '-f', `query=${CLOSER_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${held}`]))); }
      catch (error) { log(`::warning::could not read who closed #${held} from GraphQL (${firstLineOf(error)}); its fix is read from its events`); }
      const fix = closer ? closer.fix : restFix(held, item.title);
      if (fix && lacksFix(status(`repos/${repository}/compare/${fix}...${sha}`)) && onMain(status(`repos/${repository}/compare/${fix}...main`))) {
        try { log(post(`repos/${repository}/issues/${held}/comments`, { body: item.olderThanFix.replaceAll('@FIX@', fix) }).html_url); continue; }
        catch (error) { log(`::warning::could not comment on #${held} for ${item.title} (${firstLineOf(error)}); a ticket is opened instead`); }
      }
    }
    try { log(post(`repos/${repository}/issues`, { title: item.title, body: item.body, labels: TICKET_LABELS }).html_url); }
    catch (error) { log(`::warning::could not open an issue for ${item.title}: ${firstLineOf(error)}`); failed = true; }
  }
  return { failed };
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
  const filing = process.argv[2] === 'file';
  const [jobsFile, folder, sha, runUrl] = process.argv.slice(filing ? 3 : 2);
  const items = tickets({ jobs: readJsonLines(jobsFile), shards: readShards(folder), sha, runUrl });
  if (!filing) for (const item of items) console.log(JSON.stringify(item));
  else if (items.length === 0) console.log('No failure to file.');
  else if (fileTickets({ repository: process.env.GITHUB_REPOSITORY, sha, items, gh: realGh }).failed) process.exit(1);
}
