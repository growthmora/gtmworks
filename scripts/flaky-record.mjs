import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DAY, gh, ghLines, readLedger, recordingLines, stampCommitOf, stampOf, writeLedger } from './flaky-ledger.mjs';

// CI retries a failed browser test once (playwright.config.ts). A test that failed and then passed on that retry is a
// recording, made on main and in the merge queue only (#1220): a pull request's own run records nothing, so a fault it
// introduced is not filed as the test's. Each shard's Playwright JSON report (the browser-times-<shard> artifact) says which
// tests Playwright marked flaky.
//
// Every recording goes to the flaky test ledger (scripts/flaky-ledger.mjs, #2902), and a test gets an issue of its own only
// when it is work: when the ledger holds 3 of its recordings within 7 days, the issue opens labelled `flaky` and
// `ready-for-agent`, naming them. A test that has an issue already, open or closed, keeps it: a closed one is reopened, never
// a fresh one opened (#2544). A recording within 7 days of a fix's close reopens the issue at once, because the fix did not
// hold. A recording of a test whose issue is open is also commented on that issue. The rules: docs/testing.md.
//
// Usage: node scripts/flaky-record.mjs record <folder of browser-times-<shard>/times.json> <sha> <run url>
//        (the `flaky-record` job; needs GH_TOKEN and REPO; no step of it fails the job, so it never turns a run red)

const ansi = /\u001b\[[0-9;]*m/g;
const firstLine = message => (message ?? '').replace(ansi, '').split('\n').map(line => line.trim()).find(Boolean) ?? 'no error message';

/** The recordings that make a test's issue due, the days they fall in, and the days a fix's close is watched. */
export const DUE_COUNT = 3;
export const DUE_DAYS = 7;
export const FIX_DAYS = 7;
const HELD = ['ready-for-agent', 'ready-for-human'];
/** Whether an issue is open; one read with no state is. */
export const isOpen = issue => (issue?.state ?? 'open') === 'open';
/** Whether someone holds an issue: a ready label or a priority. */
export const isHeld = labels => labels.some(label => HELD.includes(label) || label.startsWith('priority:'));

/** Each test Playwright marked flaky in any shard's report, once, with every shard it was flaky in. */
export function flakyTests(shards) {
  const byName = new Map();
  for (const { shard, report } of shards) {
    const walk = (suite, path) => {
      const here = suite.title && suite.title !== suite.file ? [...path, suite.title] : path;
      for (const spec of suite.specs ?? []) for (const run of spec.tests ?? []) {
        if (run.status !== 'flaky') continue;
        const name = [suite.file, ...here, spec.title].join(' › ');
        const failed = (run.results ?? []).find(item => item.status !== 'passed' && item.status !== 'skipped');
        const record = byName.get(name) ?? { name, where: `${suite.file}:${spec.line}`, shards: [] };
        record.shards.push({ shard, failure: firstLine(failed?.error?.message) });
        byName.set(name, record);
      }
      for (const child of suite.suites ?? []) walk(child, here);
    };
    for (const suite of report.suites ?? []) walk(suite, []);
  }
  return [...byName.values()];
}

/** The title of a test's issue: GitHub refuses one over 256 characters, so a longer name is cut the same way on every run
 * and still finds its issue. The quarantine watch (scripts/quarantine.mjs, #2747) looks an issue up by it. */
export function issueTitle(name) {
  // Well formed, so a name holding half a character still encodes in its retry marker (the recorder and the quarantine
  // both make the title here, so both see the same one).
  const title = `Flaky browser test: ${name}`.toWellFormed();
  if (title.length <= 256) return title;
  // The cut never splits a character in two (a UTF-16 surrogate pair), so the title stays well formed and encodes.
  const end = /[\uD800-\uDBFF]/.test(title[254]) ? 254 : 255;
  return `${title.slice(0, end)}…`;
}

/** The comment a run adds to a test's open issue: the run, each shard and the failure. */
export function issueOf(record, { sha, runUrl }) {
  const title = issueTitle(record.name);
  const comment = [
    `Passed only on its retry at ${sha} ([run](${runUrl})):`,
    '',
    ...record.shards.map(({ shard, failure }) => `- shard ${shard}: \`${failure.replaceAll('`', "'")}\``),
    '',
    retryMarker(title),
  ].join('\n');
  return { title, comment };
}

/** The hidden line a recorder comment ends with, naming the test it records: an issue may record several tests, and the
 * quarantine counts the comment only for this one (#2960). */
export const retryMarker = title => `<!-- flaky-retry: ${encodeURIComponent(title)} -->`;
/** The title a comment's retry marker, its last line, names, or undefined when it has none. */
export function retriedTitle(body) {
  // Only the comment's last line is its marker: a failure line above it that quotes a marker names no test.
  const found = String(body ?? '').match(/(?:^|\n)<!-- flaky-retry: (\S+) -->\s*$/);
  if (!found) return undefined;
  try { return decodeURIComponent(found[1]); } catch { return undefined; }
}

/** A recording's key: its run and its test. A step or a job run again over the same run's reports writes it once, and the
 * one-time move keys a recording it reads from an issue the same way, so a run both met counts once. */
export const recordingKey = (run, title) => `${run} ${title}`;

/** This run's recordings as the ledger keeps them, each keyed by its run and test. */
export function ledgerEntries(records, { sha, runUrl, at }) {
  return records.map(record => ({ key: recordingKey(runUrl, issueTitle(record.name)), title: issueTitle(record.name), where: record.where, at, sha, run: runUrl, shards: record.shards }));
}

/** The title, body and labels of a test's issue when it is due, naming the recordings that made it so; `lead`, when given,
 * says why in place of the 3 recordings (the quarantine's reason). */
export function dueIssue({ title, recordings, ledger, labels = ['flaky', 'ready-for-agent'], lead }) {
  const where = recordings.findLast(entry => entry.where)?.where;
  const body = [
    `${lead ?? `${where ? `\`${where}\`` : 'This test'} failed and then passed on CI's one retry ${recordings.length} times within ${DUE_DAYS} days, so it is work now (docs/testing.md, "Recording an unstable test", #2902).`} Its recordings are in the flaky test ledger${ledger ? ` (#${ledger})` : ''}; each later run on main or in the merge queue where it passes only on its retry adds a comment below.`,
    '',
    'Shape: unknown',
    '',
    'The pull request that closes this issue sets the shape above to the kind of fault it fixed, or to `other: <the cause it found, in one line>` (docs/testing.md, "The shape of a flaky issue", #2757); `check` fails a closing pull request that leaves it unknown.',
    '',
    'Fix the test at its cause. A recording within 7 days of the fix\'s close reopens this issue, because the fix did not hold.',
    '',
    '## The recordings that made it due',
    '',
    ...recordings.flatMap(recordingLines),
  ].join('\n');
  return { title, body, labels };
}

/** The items of an issue's "## Also records" list, one per line as written (#2544). */
export function alsoRecordItems(body) {
  const items = [];
  let inside = false;
  for (const raw of String(body ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (/^#{1,6}\s/.test(line)) { inside = /^##\s+Also records$/i.test(line); continue; }
    const item = inside ? line.match(/^[-*]\s+(.+)$/)?.[1] : undefined;
    if (item) items.push(item);
  }
  return items;
}

/** The titles a flaky issue lists under "## Also records", one per line (#2544): each line as written and with its
 * trailing "(#n)", the issue that was merged in, taken off. */
export function alsoRecords(body) {
  return alsoRecordItems(body).flatMap(item => {
    const bare = item.replace(/\s+\(#\d+\)$/, '');
    return bare === item ? [item] : [item, bare];
  });
}

/** The number of the flaky issue that records a test titled `title`, or undefined when it has none (#2544, #2902). An issue
 * read with no state is open. An open issue wins over a closed one, and a closed one over one closed as a duplicate (whose
 * test the issue it duplicates lists); within each, the issue's own title wins over another's "## Also records" list, and
 * of several that match the oldest wins. So a test has one issue for good, whether that issue is open or closed. */
export function recordingIssue(title, issues) {
  const oldest = [...issues].sort((a, b) => a.number - b.number);
  const rank = issue => isOpen(issue) ? 0 : issue.state_reason === 'duplicate' ? 2 : 1;
  for (const tier of [0, 1, 2]) {
    const here = oldest.filter(issue => rank(issue) === tier);
    const found = here.find(issue => issue.title === title) ?? (tier < 2 ? here.find(issue => alsoRecords(issue.body).includes(title)) : undefined);
    if (found) return found.number;
  }
  return undefined;
}

const MOVED = /<!-- flaky-ledger-moved: (\S+) -->/;
/** The marker the one-time move (scripts/flaky-move.mjs) writes on an issue it closes: its close moved the issue's recordings
 * to the ledger, so they still count. */
export const movedMarker = at => `<!-- flaky-ledger-moved: ${new Date(Math.floor(at / 1000) * 1000).toISOString()} -->`;
/** The body without the move's marker, or undefined when it holds none. A reopen takes it out, so a later close counts from
 * its own time (#2960). */
export const withoutMovedMarker = body => (MOVED.test(String(body ?? '')) ? String(body).replace(/\n*<!-- flaky-ledger-moved: \S+ -->\n*/, '\n') : undefined);

/** From when a closed issue's recordings count: after its close, since a person who closes an issue has dealt with what came
 * before. The one-time move's close is not such a close: the recordings it moved count as they did. An open issue counts
 * them all. */
export function countsFrom(issue) {
  if (!issue || issue.state !== 'closed' || !issue.closed_at) return -Infinity;
  const closed = Date.parse(issue.closed_at);
  const moved = Date.parse(String(issue.body ?? '').match(MOVED)?.[1] ?? '');
  if (issue.state_reason === 'not_planned' && Number.isFinite(moved) && closed >= moved - 1000 && closed - moved <= 60 * 60 * 1000) return -Infinity;
  return closed;
}

/** When a fix closed a closed issue: the `Fix closed:` stamp flaky-shape.yml writes on a person's close as completed with a
 * shape set (`check` holds a closing pull request to one), or undefined. A close as completed with no stamp (the old 7-day
 * sweep's, CI's own) is no fix. */
export function fixClosedAt(issue) {
  if (!issue || issue.state !== 'closed' || issue.state_reason !== 'completed') return undefined;
  return stampOf(issue.body);
}

/** What the recordings ask of the issues, from the ledger as read and every flaky issue (open and closed):
 *  - a test whose issue was closed by a fix and that was recorded within 7 days of that close: `reopen`, the fix did not hold;
 *  - a test with 3 recordings within 7 days (counted after its issue's last close, or after the `Fix closed:` stamp of an
 *    open one): `open` when it has no issue, `reopen` when its issue is closed, `ready` when its issue is open and nobody
 *    holds it;
 *  - anything else: nothing, since a recording is no work yet, and an issue someone holds is theirs.
 * A fix's stamp that names the merge that closed it holds a recording to it: only a recording whose commit `contains` that
 * merge is the fix not holding, since a run begun on a commit before the fix ran the code it replaced, though its recorder
 * ran after the close (#3529); the merge's own commit holds it. A stamp naming no merge, or only a commit (the default
 * branch's tip of an older stamp, which may be a later merge than the fix's, #3660), counts every recording after its time.
 * `contains(commit, sha)` answers true, false, or undefined when GitHub cannot say, which counts.
 * Returns `[{ action, reason: 'due' | 'fix', title, issue?, recordings }]`, one per issue. */
export function issuePlans({ entries, issues, now, contains = () => undefined }) {
  const byTitle = new Map();
  for (const entry of entries) byTitle.set(entry.title, [...(byTitle.get(entry.title) ?? []), entry]);
  const byIssue = new Map();
  const plans = [];
  for (const [title, mine] of [...byTitle].sort((a, b) => a[0].localeCompare(b[0]))) {
    const number = recordingIssue(title, issues);
    const issue = issues.find(item => item.number === number);
    let plan;
    if (issue && isOpen(issue)) {
      // An open issue a fix closed and a watch reopened (#2466) carries its `Fix closed:` stamp: what came before it is the
      // fault the fix dealt with, as for a closed issue (`countsFrom`).
      const from = stampOf(issue.body) ?? -Infinity;
      const recent = mine.filter(entry => entry.at > from && now - entry.at <= DUE_DAYS * DAY);
      if (!isHeld(issue.labels ?? []) && recent.length >= DUE_COUNT) plan = { action: 'ready', reason: 'due', title, issue: number, recordings: recent };
    } else {
      const fix = fixClosedAt(issue);
      const commit = fix === undefined ? undefined : stampCommitOf(issue.body);
      const early = fix === undefined ? [] : mine.filter(entry => entry.at > fix && entry.at - fix <= FIX_DAYS * DAY && (!commit || contains(commit, entry.sha) !== false));
      const from = countsFrom(issue);
      const recent = mine.filter(entry => entry.at > from && now - entry.at <= DUE_DAYS * DAY);
      if (early.length > 0) plan = { action: 'reopen', reason: 'fix', title, issue: number, recordings: early };
      else if (recent.length >= DUE_COUNT) plan = issue ? { action: 'reopen', reason: 'due', title, issue: number, recordings: recent } : { action: 'open', reason: 'due', title, recordings: recent };
    }
    if (!plan) continue;
    // Two tests one issue records (its "## Also records" list) are one plan for it.
    const same = plan.issue === undefined ? undefined : byIssue.get(plan.issue);
    if (same) { same.recordings = [...same.recordings, ...plan.recordings].sort((a, b) => a.at - b.at); if (plan.reason === 'fix') same.reason = 'fix'; continue; }
    if (plan.issue !== undefined) byIssue.set(plan.issue, plan);
    plans.push(plan);
  }
  return plans;
}

/** The comment that tells an issue why it is work again. */
export function planComment(plan, { ledger, closedAt }) {
  const lines = plan.reason === 'fix'
    ? [`This issue was closed as fixed at ${new Date(closedAt).toISOString()}, and its test passed only on its retry again within ${FIX_DAYS} days of that close, so the fix did not hold (#2544). It is open again as \`ready-for-agent\`.`]
    : [`This test passed only on its retry ${plan.recordings.length} times within ${DUE_DAYS} days (the flaky test ledger${ledger ? `, #${ledger}` : ''}), so it is work now: \`ready-for-agent\` (#2902).`];
  return [...lines, '', ...plan.recordings.flatMap(recordingLines)].join('\n');
}

/** The labels an issue that is work again holds: its own, without the ones that say it waits, and `ready-for-agent`. */
export const readyLabels = labels => [...new Set([...labels.filter(name => name !== 'needs-info' && name !== 'needs-triage'), 'flaky', 'ready-for-agent'])];

/** Every shard's report under the folder; a shard that wrote none, or an unreadable one, is left out. */
function readShards(folder) {
  const shards = [];
  for (const entry of readdirSync(folder).sort()) {
    const shard = entry.match(/^browser-times-(.+)$/)?.[1];
    const file = join(folder, entry, 'times.json');
    if (!shard || !existsSync(file)) continue;
    try { shards.push({ shard, report: JSON.parse(readFileSync(file, 'utf8')) }); } catch { /* an unreadable report is no report */ }
  }
  return shards.sort((a, b) => a.shard.localeCompare(b.shard, 'en', { numeric: true }));
}

const issueFields = '{number, title, body, state, state_reason, closed_at, labels: [.labels[].name]}';
/** Every flaky issue, open and closed, with its body: the one list a test's issue is found in. */
export const flakyIssues = repo => ghLines(['api', '-X', 'GET', `repos/${repo}/issues`, '-f', 'labels=flaky', '-f', 'state=all', '-f', 'per_page=100', '--paginate', '--jq', `.[] | select(.pull_request == null) | ${issueFields}`]);

/** Each step on its own: one that fails is a warning, and the next still runs. */
function attempt(what, work) {
  try { return work(); } catch (error) { console.log(`::warning::could not ${what}: ${error.message.split('\n')[0]}`); return undefined; }
}

/** Opens a test's issue (`dueIssue`'s fields), for the recorder and the quarantine alike. Two runs at once may both open one;
 * the newer then closes its own as a duplicate of the older and returns the older, so the test still has one issue. */
export function openTestIssue(repo, fields) {
  const number = Number(gh(['api', `repos/${repo}/issues`, '-f', `title=${fields.title}`, '-f', `body=${fields.body}`, ...fields.labels.flatMap(label => ['-f', `labels[]=${label}`]), '--jq', '.number']).trim());
  console.log(`Opened #${number} for ${fields.title}.`);
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const twins = ghLines(['api', '-X', 'GET', `repos/${repo}/issues`, '-f', 'labels=flaky', '-f', 'state=all', '-f', `since=${since}`, '-f', 'per_page=100', '--paginate', '--jq', `.[] | select(.pull_request == null) | ${issueFields}`])
    .filter(issue => issue.number < number && issue.title === fields.title && issue.state_reason !== 'duplicate');
  if (twins.length === 0) return number;
  const older = Math.min(...twins.map(issue => issue.number));
  gh(['api', `repos/${repo}/issues/${number}/comments`, '-f', `body=Another run opened #${older} for this test at the same time, so this one closes as its duplicate: one test, one issue (#2544).`, '--jq', '.html_url']);
  gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${number}`, '-f', 'state=closed', '-f', 'state_reason=duplicate', '--jq', '.number']);
  console.log(`#${number} closed as a duplicate of #${older}, which another run opened at the same time.`);
  return older;
}

/** Opens a due test's issue, naming the recordings that made it due. */
const openIssue = (repo, plan, ledger) => openTestIssue(repo, dueIssue({ title: plan.title, recordings: plan.recordings, ledger }));

/** Reopens a closed issue, or readies an open one, as `ready-for-agent`, with one comment saying why.
 * shortcut: two runs that ready the same issue at once each add the comment (GitHub has no conditional reopen); the issue
 * is still one, and the second comment repeats the first. Upgrade if it is seen. */
function readyIssue(repo, plan, issue, ledger) {
  // The marker is taken out of the body as it is now, not as this run first read it, so a person's edit since is kept.
  const body = MOVED.test(String(issue.body ?? '')) ? withoutMovedMarker(gh(['api', `repos/${repo}/issues/${issue.number}`, '--jq', '.body']).replace(/\n$/, '')) : undefined;
  gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${issue.number}`, '-f', 'state=open', ...(body === undefined ? [] : ['-f', `body=${body}`]), ...readyLabels(issue.labels ?? []).flatMap(name => ['-f', `labels[]=${name}`]), '--jq', '.number']);
  gh(['api', `repos/${repo}/issues/${issue.number}/comments`, '-f', `body=${planComment(plan, { ledger, closedAt: fixClosedAt(issue) })}`, '--jq', '.html_url']);
  console.log(`${plan.action === 'ready' ? 'Readied' : 'Reopened'} #${issue.number} as ready-for-agent (${plan.reason === 'fix' ? 'the fix did not hold' : `${plan.recordings.length} recordings within ${DUE_DAYS} days`}).`);
}

/** Whether the commit `sha` holds the commit `commit` (GitHub's compare: `sha` is it or after it), each pair asked once;
 * undefined when GitHub cannot say. */
export function commitContains(repo) {
  const known = new Map();
  return (commit, sha) => {
    const key = `${commit}...${sha}`;
    if (!known.has(key)) {
      const status = sha ? attempt(`compare ${sha} with the fix's ${commit}`, () => gh(['api', `repos/${repo}/compare/${commit}...${sha}`, '--jq', '.status']).trim()) : undefined;
      known.set(key, status === 'ahead' || status === 'identical' ? true : status === 'behind' || status === 'diverged' ? false : undefined);
    }
    return known.get(key);
  };
}

/** The job: writes this run's recordings to the ledger, comments each on its test's open issue, then opens, reopens or
 * readies the issue of each test the ledger shows due. It reads the whole ledger, so a test a failed run left due is
 * handled by the next. No step of it fails it. */
export function record(env, [folder, sha, runUrl]) {
  const repo = env.REPO;
  const now = Date.now();
  const records = flakyTests(folder && existsSync(folder) ? readShards(folder) : []);
  if (records.length === 0) { console.log('No browser test passed only on its retry.'); return; }
  const entries = ledgerEntries(records, { sha, runUrl, at: now });
  const ledger = attempt('write to the flaky test ledger', () => writeLedger(repo, entries));
  const issues = attempt('read the flaky issues', () => flakyIssues(repo));
  if (!issues) return;
  for (const found of records) {
    const { title, comment } = issueOf(found, { sha, runUrl });
    const number = recordingIssue(title, issues);
    const issue = issues.find(item => item.number === number);
    if (issue && isOpen(issue)) attempt(`comment on #${number} for ${title}`, () => gh(['api', `repos/${repo}/issues/${number}/comments`, '-f', `body=${comment}`, '--jq', '.html_url']));
  }
  // The ledger as it is now, this run's recordings and any other run's included; this run's are added in case the read
  // missed them, and count once by their key.
  const read = attempt('read the flaky test ledger', () => readLedger(repo, { now }));
  const known = new Set((read ?? []).map(entry => entry.key));
  const all = [...(read ?? []), ...entries.filter(entry => !known.has(entry.key))];
  const plans = issuePlans({ entries: all, issues, now, contains: commitContains(repo) });
  if (plans.length === 0) console.log(`No test has ${DUE_COUNT} recordings within ${DUE_DAYS} days or a recording after a fix's close.`);
  for (const plan of plans) {
    if (plan.action === 'open') attempt(`open an issue for ${plan.title}`, () => openIssue(repo, plan, ledger));
    else attempt(`ready #${plan.issue} for ${plan.title}`, () => readyIssue(repo, plan, issues.find(item => item.number === plan.issue), ledger));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'record') {
    try { record(process.env, rest); } catch (error) { console.log(`::warning::the flaky recorder stopped: ${error.message}`); }
  } else {
    console.error('usage: node scripts/flaky-record.mjs record <folder of browser-times-<shard>/times.json> <sha> <run url>');
    process.exit(2);
  }
}
