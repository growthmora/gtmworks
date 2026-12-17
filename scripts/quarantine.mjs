// The merge-queue quarantine (#2747). A browser test whose failure fails the groups of 2 or more different pull requests
// inside 4 hours is skipped in the queue's own run until its fix merges, so one flaky test stops sending every entry behind
// it to run again (about 30 minutes each time). Why, the limits and the rules: docs/testing.md, "The quarantine".
//
// The list is `tests/quarantine.json`: `[{ "test": "<file> › <title>", "issue": <n>, "since": "<ISO date>" }]`, `test`
// written as `scripts/flaky-record.mjs` names a test, `issue` the test's `flaky` issue. A test is taken when it passed on a
// retry within 14 days by the flaky test ledger (scripts/flaky-ledger.mjs, #2902), or has an open `flaky` issue; one with no
// issue gets one, opened at `priority:p0` and `ready-for-agent`.
//
//   node scripts/quarantine.mjs watch      (quarantine.yml) reads the failed groups of the last 4 hours, and opens one pull request
//                                          that adds each test that failed for 2 pull requests, with auto-merge armed
//   node scripts/quarantine.mjs expire     (quarantine-daily.yml) reopens the issue of an entry older than 7 days at priority:p0,
//                                          and fails
//   node scripts/quarantine.mjs check-pr   (`check`, on a pull request) reads PR_BODY, REPO and BASE_REF; fails a pull request
//                                          that closes a quarantined test's issue and keeps its entry, and one that removes
//                                          an entry and does not close its issue
//   node scripts/quarantine.mjs summary    (`check`, in the queue) lists the skipped tests with their issues in the run's summary
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { closedIssues } from './flaky-repeat.mjs';
import { caseDecisions, readRows } from './testing-doc.mjs';
import { dueIssue, isOpen, issueTitle, openTestIssue, recordingIssue, retriedTitle, withoutMovedMarker } from './flaky-record.mjs';
import { COMMENT_JQ, READ_DAYS, byRecorder, readLedger } from './flaky-ledger.mjs';
import { FILE, LIMIT, MAX_DAYS, MIN_PULL_REQUESTS, SEPARATOR, WINDOW_HOURS, isProtected, parseList, parseTest } from './quarantine-list.mjs';

const DAY = 24 * 60 * 60 * 1000;
/** Pull request numbers as references: `#11, #12`. */
const refs = prs => prs.map(n => `#${n}`).join(', ');

/** The list as the file keeps it: one entry a line, so two entries added by two pull requests are two lines. */
export function formatList(entries) {
  if (entries.length === 0) return '[]\n';
  const line = ({ test, issue, since }) => `  { "test": ${JSON.stringify(test)}, "issue": ${issue}, "since": ${JSON.stringify(since)} }`;
  return `[\n${entries.map(line).join(',\n')}\n]\n`;
}

/** What is wrong with a list: more than the limit, an entry that names no test, no issue or no date, the date still to
 * come, and a test twice. The age is not judged here: the daily check does it (`staleEntries`). */
export function entryProblems(entries, { today }) {
  const problems = [];
  if (entries.length > LIMIT) problems.push(`${entries.length} entries: the list holds ${LIMIT} at most`);
  const seen = new Set();
  for (const entry of entries) {
    const name = entry?.test ?? '(no test)';
    if (!parseTest(entry?.test)) problems.push(`${name}: not written as "<spec file> › <title>"`);
    else if (isProtected(entry.test)) problems.push(`${name}: a sign-in or Company isolation test is never quarantined`);
    if (!Number.isInteger(entry?.issue) || entry.issue <= 0) problems.push(`${name}: names no issue`);
    const since = Date.parse(`${entry?.since}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entry?.since ?? '') || Number.isNaN(since)) problems.push(`${name}: no ISO date it was added`);
    else if (since > Date.parse(`${today}T00:00:00Z`)) problems.push(`${name}: added on ${entry.since}, a date still to come`);
    if (seen.has(entry?.test)) problems.push(`${name}: listed twice`);
    seen.add(entry?.test);
  }
  return problems;
}

/** The entries older than 7 days, as the set-aside list counts them (whole days). */
export function staleEntries(entries, now) {
  return entries.filter(({ since }) => Math.floor((now - Date.parse(`${since}T00:00:00Z`)) / DAY) > MAX_DAYS);
}

/** The test names a Playwright JSON report says failed (after the retry), `<file> › <describe …> › <title>`, once each. */
export function failedTests(report) {
  const names = new Set();
  const walk = (suite, path) => {
    const here = suite.title && suite.title !== suite.file ? [...path, suite.title] : path;
    for (const spec of suite.specs ?? []) {
      if ((spec.tests ?? []).some(run => run.status === 'unexpected')) names.add([suite.file, ...here, spec.title].join(SEPARATOR));
    }
    for (const child of suite.suites ?? []) walk(child, here);
  };
  for (const suite of report?.suites ?? []) walk(suite, []);
  return [...names];
}

/** The cases a sign-in or Company-isolation "stays" row protects, named as an entry names them: never set aside, so never
 * quarantined (tests/set-aside.test.mjs reads the same rows). A case is `<file> › <title>` in its row, as in
 * set-aside.json. */
export function rowProtectedNames(rows) {
  const names = new Set();
  for (const row of rows) if (row.decision === 'stays' && /sign-in|isolation/i.test(row.why)) names.add(`${row.file} › ${row.title}`);
  return names;
}

/** The pull request a queue group is for, from its branch `gh-readonly-queue/<base>/pr-<n>-<sha>`: the last one queued in the group. */
export function pullRequestOf(branch) {
  const match = String(branch ?? '').match(/^gh-readonly-queue\/.+\/pr-(\d+)-[0-9a-f]+$/);
  return match ? Number(match[1]) : undefined;
}

/** The tests to quarantine, from the failed groups of the last 4 hours (`runs`: id, createdAt, the pull request, the tests that
 * failed in it), the `flaky` issues (open and closed) and the ledger's recordings. A test is due when groups of 2 or more
 * different pull requests failed on it and it is not listed yet (`protectedNames`: the cases whose rows protect them, #2763),
 * and it passed on a retry: the ledger holds a recording of it within 14 days, or the recorder commented on its open `flaky`
 * issue about it within 14 days (`retried`, #2902, #2960). Its
 * `issue` is the one it has, open or closed, or undefined when it has none and needs one. One that did neither is `unfiled`:
 * it never passed on a retry, so it is more likely a fault a change made than a flake, and the queue keeps running it. A
 * sign-in or Company-isolation test is never due. */
export function dueTests({ runs, entries, issues, ledger = [], now, protectedNames = new Set(), retried = () => false }) {
  const from = now - WINDOW_HOURS * 60 * 60 * 1000;
  const byTest = new Map();
  for (const run of runs) {
    if (run.pr === undefined || Date.parse(run.createdAt) < from) continue;
    for (const test of run.failed) byTest.set(test, new Set([...(byTest.get(test) ?? []), run.pr]));
  }
  const listed = new Set(entries.map(entry => entry.test));
  const due = [];
  const unfiled = [];
  const protectedTests = [];
  for (const [test, set] of [...byTest].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))) {
    if (set.size < MIN_PULL_REQUESTS || listed.has(test)) continue;
    const prs = [...set].sort((a, b) => a - b);
    if (isProtected(test) || protectedNames.has(test)) { protectedTests.push({ test, prs }); continue; }
    const title = issueTitle(test);
    const issue = recordingIssue(title, issues);
    const recordings = ledger.filter(entry => entry.title === title && now - entry.at <= READ_DAYS * DAY);
    // An open issue shows a retry only when the recorder commented on it about this test within 14 days (`retried`, which
    // reads its comments); a person's comment or edit shows nothing (#2960).
    const open = recordings.length === 0 && issues.some(item => item.number === issue && isOpen(item)) && retried(issue, title);
    if (!open && recordings.length === 0) unfiled.push({ test, prs });
    else due.push({ test, issue, prs, recordings });
  }
  return { due, unfiled, protectedTests };
}

/** What a pull request does wrong by the list, given the list before it (the base's) and after it (its own), and the
 * issues its body closes: it closes a quarantined test's issue and keeps the entry, or removes an entry and does not close
 * the issue. The fix is the way out, and nothing else. */
export function closureProblems({ before, after, closed }) {
  const problems = [];
  const closes = new Set(closed);
  const kept = new Set(after.map(entry => entry.test));
  const keptWithIssue = new Set(after.map(entry => `${entry.test}\n${entry.issue}`));
  for (const entry of after) {
    if (closes.has(entry.issue)) problems.push(`${entry.test}: this pull request closes #${entry.issue} and leaves the test in ${FILE}; the fix removes its entry in the same change`);
  }
  for (const entry of before) {
    // An entry whose issue is changed is no entry kept: the issue that owns the fix is closed and the test stays skipped.
    if (kept.has(entry.test) && !keptWithIssue.has(`${entry.test}\n${entry.issue}`) && closes.has(entry.issue)) problems.push(`${entry.test}: this pull request closes #${entry.issue} and leaves the test in ${FILE} under another issue; the fix removes its entry in the same change`);
    if (!kept.has(entry.test) && !closes.has(entry.issue)) problems.push(`${entry.test}: its entry is removed from ${FILE} and this pull request does not close #${entry.issue}; an entry leaves only with the fix that closes its issue`);
  }
  return problems;
}

/** The run summary's section: the tests the queue skipped, each with its issue. */
export function summary(entries) {
  if (entries.length === 0) return '### Quarantined tests (#2747)\n\nNo test is skipped in this merge-queue run.\n';
  return [
    '### Quarantined tests (#2747)',
    '',
    `${entries.length} test${entries.length === 1 ? ' is' : 's are'} skipped in this merge-queue run, until the fix that closes its issue merges. Each still runs on a pull request's own run and on \`main\`.`,
    '',
    '| Test | Issue | Since |',
    '|---|---|---|',
    ...entries.map(({ test, issue, since }) => `| ${test.replaceAll('|', '\\|')} | #${issue} | ${since} |`),
    '',
  ].join('\n');
}

/** The branch, title and body of the pull request that adds these tests; the body only references the issues, because a
 * closing keyword would close the issue the fix must close. */
export function quarantinePullRequest(added, today) {
  const issues = added.map(item => `#${item.issue}`).join(', ');
  const title = added.length === 1
    ? `ci(quarantine): ${added[0].test.split(SEPARATOR)[0]} is skipped in the merge queue until #${added[0].issue} is fixed`
    : `ci(quarantine): ${added.length} flaky tests are skipped in the merge queue until their fixes merge`;
  const body = [
    // The marker is what the next run reads (a title may hold a backtick, which the line above would end on); the line is for people.
    ...added.map(item => `- Quarantines #${item.issue}: \`${item.test}\` failed the merge-queue groups of pull requests ${refs(item.prs)} within ${WINDOW_HOURS} hours. <!-- quarantines:${item.issue}:${encodeURIComponent(item.test)} -->`),
    '',
    `It is skipped in the merge queue's run only; it still runs, and still gates, on every pull request's own run and on \`main\`. Its issue (${issues}) stays \`priority:p0\` and \`ready-for-agent\`, so the fix is built first, and the fix removes the entry in the same change (docs/testing.md, "The quarantine", #2747).`,
    '',
    'Opened by `quarantine.yml`.',
  ].join('\n');
  // The tests are in the name: two tests of one issue are two proposals, and a branch both push to would refuse the second (#2772).
  const tests = createHash('sha1').update(added.map(item => item.test).sort().join('\n')).digest('hex').slice(0, 7);
  return { branch: `quarantine/${today}-${added.map(item => item.issue).join('-')}-${tests}`, title, body };
}

// --- the commands: the parts that talk to GitHub and git -------------------------------------------------------------

const gh = (args, options = {}) => {
  const run = spawnSync('gh', args, { encoding: options.binary ? 'buffer' : 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 300_000, input: options.input });
  if (run.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${String(run.stderr || run.error?.message || '').trim()}`);
  return run.stdout;
};
const ghJson = args => JSON.parse(gh(args) || 'null');
const ghLines = args => gh(args).split('\n').filter(Boolean).map(line => JSON.parse(line));
const git = (...args) => {
  const run = spawnSync('git', args, { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${(run.stderr || '').trim()}`);
  return run.stdout;
};
const readList = () => parseList(existsSync(FILE) ? readFileSync(FILE, 'utf8') : '');
const today = () => new Date().toISOString().slice(0, 10);

/** The tests each failed group of the last 4 hours failed, from its shards' own reports (the `browser-times-<n>` artifacts). */
function failedGroups(repo, now) {
  const from = new Date(now - WINDOW_HOURS * 60 * 60 * 1000).toISOString().replace(/\.\d+Z$/, 'Z');
  const runs = ghLines(['api', '-X', 'GET', `repos/${repo}/actions/workflows/ci.yml/runs`, '-f', 'event=merge_group', '-f', 'status=failure', '-f', `created=>=${from}`, '-f', 'per_page=100', '--jq', '.workflow_runs[] | {id, createdAt: .created_at, branch: .head_branch}']);
  const dir = mkdtempSync(join(tmpdir(), 'quarantine-'));
  return runs.map(({ id, createdAt, branch }) => {
    const pr = pullRequestOf(branch);
    const failed = new Set();
    if (pr !== undefined) {
      const artifacts = ghLines(['api', '-X', 'GET', `repos/${repo}/actions/runs/${id}/artifacts`, '-f', 'per_page=100', '--jq', '.artifacts[] | select(.expired == false and (.name | startswith("browser-times-"))) | .id']);
      for (const artifact of artifacts) {
        const zip = join(dir, `${id}-${artifact}.zip`);
        writeFileSync(zip, gh(['api', `repos/${repo}/actions/artifacts/${artifact}/zip`], { binary: true }));
        const unzip = spawnSync('unzip', ['-p', zip, 'times.json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        // A shard that wrote no report (a boot fault) names no test.
        if (unzip.status !== 0) continue;
        try { for (const name of failedTests(JSON.parse(unzip.stdout))) failed.add(name); } catch { /* an unreadable report is no report */ }
      }
    }
    console.log(`group run ${id} (${branch}): ${failed.size} failed test(s)`);
    return { id, createdAt, pr, failed: [...failed] };
  });
}

function watch(env) {
  const repo = env.REPO;
  const now = Date.now();
  const entries = readList();
  // Every flaky issue, open and closed: a test keeps its one issue for good (#2902).
  const issues = ghLines(['api', '-X', 'GET', `repos/${repo}/issues`, '-f', 'labels=flaky', '-f', 'state=all', '-f', 'per_page=100', '--paginate', '--jq', '.[] | select(.pull_request == null) | {number, title, body, state, state_reason}']);
  let ledger = [];
  try { ledger = readLedger(repo, { now }); } catch (error) { console.log(`::warning::the flaky test ledger could not be read, so only an open flaky issue shows a test passed on a retry: ${error.message.split('\n')[0]}`); }
  // An open quarantine pull request is finished if a step failed after it opened, whether or not anything is due: it blocks the
  // others until it merges (#2781).
  // Only the workflow's own: a `quarantine/` branch of this repository into main, never a fork's or another base's (#2763).
  // Every page: a proposal beyond the first 100 open pull requests is still open (#2777).
  const open = ghLines(['api', '-X', 'GET', `repos/${repo}/pulls`, '-f', 'state=open', '-f', 'per_page=100', '--paginate', '--jq', '.[]']).filter(pull => pull.head.ref.startsWith('quarantine/') && pull.head.repo?.full_name === repo && pull.base?.ref === 'main');
  // By the test the pull request names, not by its issue: one issue can record several tests, and a pull request for one does
  // not add the others (#2767).
  const waiting = new Map(open.flatMap(pull => [...(pull.body ?? '').matchAll(/<!-- quarantines:(\d+):(\S+) -->/g)].map(match => [decodeURIComponent(match[2]), pull])));
  for (const pull of open) resume(repo, pull);
  const { due, unfiled, protectedTests } = dueTests({ runs: failedGroups(repo, now), entries, issues, ledger, now, protectedNames: rowProtectedNames(caseDecisions(readRows())), retried: (number, title) => recentlyRecorded(repo, number, title, now) });
  for (const { test, prs } of protectedTests) console.log(`::notice::${test} failed the groups of ${refs(prs)}, but a sign-in or Company isolation test is never quarantined: it stays in the queue's run.`);
  for (const { test, prs } of unfiled) console.log(`::notice::${test} failed the groups of ${refs(prs)}, and neither the flaky test ledger within ${READ_DAYS} days nor an open flaky issue shows it passed on a retry: it stays in the queue's run.`);
  if (due.length === 0) { console.log('No test failed the groups of 2 different pull requests within 4 hours and is not quarantined yet.'); return; }
  const room = LIMIT - entries.length;
  const added = [];
  for (const item of due) {
    if (waiting.has(item.test)) {
      const pull = waiting.get(item.test);
      console.log(`${item.test}: an open quarantine pull request (#${pull.number}) already adds it.`);
      continue;
    }
    // Two proposals made from one list both rewrite its lines, so the second conflicts once the first merges: one at a time. The
    // test is still due when that one has merged, since it keeps failing the groups (#2774).
    if (open.length > 0) {
      console.log(`::notice::${item.test}: the open quarantine pull request #${open[0].number} changes ${FILE}, so this one is opened after it merges.`);
      continue;
    }
    if (added.length >= room) {
      console.log(`::warning::${item.test}: the list holds ${LIMIT} tests, so it stays in the queue's run.`);
      if (item.issue !== undefined) gh(['api', `repos/${repo}/issues/${item.issue}/comments`, '-f', `body=This test failed the merge-queue groups of pull requests ${refs(item.prs)} within ${WINDOW_HOURS} hours, and ${FILE} already holds ${LIMIT} tests, so it stays in the queue's run (#2747). Fixing the quarantined ones first makes room.`]);
      continue;
    }
    added.push(item);
  }
  if (added.length === 0) return;
  const day = today();
  // From `main` as it is now: a proposal that merged since the list was read changed the file, and one made from the older
  // text would conflict with it (#2781).
  git('fetch', '--no-tags', 'origin', 'main');
  git('switch', '--detach', 'FETCH_HEAD');
  const current = readList();
  const fresh = added.filter(({ test }) => !current.some(entry => entry.test === test));
  if (fresh.length === 0) { console.log('Every due test is on the list already.'); return; }
  // The list is judged before anything is opened, a test with no issue yet standing in with a placeholder, so a list that
  // would be wrong leaves no issue behind.
  const problems = entryProblems([...current, ...fresh.map(({ test, issue }) => ({ test, issue: issue ?? 1, since: day }))], { today: day });
  if (problems.length > 0) throw new Error(`the list would be wrong: ${problems.join('; ')}`);
  // A test the ledger shows passed on a retry and that has no issue yet gets one, the issue its entry and its fix name.
  for (const item of fresh) if (item.issue === undefined) item.issue = openIssue(repo, item);
  const next = [...current, ...fresh.map(({ test, issue }) => ({ test, issue, since: day }))];
  const { branch, title, body } = quarantinePullRequest(fresh, day);
  git('config', 'user.name', 'github-actions[bot]');
  git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
  // The issue is built first while its test is skipped (docs/testing.md): an issue the recorder opened, or one a fix closed, is
  // set here, before anything is pushed, and a failure leaves no branch behind (#2767, #2772).
  for (const { issue } of fresh) holdIssue(repo, issue);
  git('switch', '-c', branch);
  writeFileSync(FILE, formatList(next));
  git('add', FILE);
  git('commit', '-m', title);
  // Its own branch for these tests: one a failed step left with no pull request is written again, not refused (#2772).
  git('push', '--force', 'origin', `HEAD:refs/heads/${branch}`);
  const number = ghJson(['api', `repos/${repo}/pulls`, '-f', `title=${title}`, '-f', `head=${branch}`, '-f', 'base=main', '-f', `body=${body}`, '--jq', '{number}']).number;
  console.log(`Opened #${number}: ${title}`);
  requestCheck(repo, branch);
  armAutoMerge(repo, number);
}

// A pull request opened with the workflow's token starts no `pull_request` run, so its `check` is asked for by a manual run
// on the branch (docs/testing.md); auto-merge then waits for it and for the queue.
function requestCheck(repo, branch) {
  gh(['workflow', 'run', 'ci.yml', '--ref', branch, '-R', repo]);
}

function armAutoMerge(repo, number) {
  gh(['pr', 'merge', String(number), '--auto', '--squash', '-R', repo]);
  console.log(`Auto-merge armed on #${number}.`);
}

/** Finishes what a quarantine pull request opened by an earlier run is missing: a step that failed after it opened leaves it
 * waiting for ever, since every later run skips it. A pull request whose auto-merge is on is set up; one in the queue has
 * none and refuses to be armed, which is no failure. */
function resume(repo, pull) {
  if (pull.auto_merge) return;
  const runs = ghJson(['api', '-X', 'GET', `repos/${repo}/actions/workflows/ci.yml/runs`, '-f', `branch=${pull.head.ref}`, '-f', 'per_page=1', '--jq', '.total_count']);
  if (!runs) requestCheck(repo, pull.head.ref);
  try { armAutoMerge(repo, pull.number); } catch (error) { console.log(`::notice::#${pull.number}: auto-merge is not armed again (${error.message.split('\n')[0]}).`); }
}

/** Whether a comment shows that the recorder saw a test pass on its retry since `since` (#2960): a run's comment, `Passed
 * only on its retry at …`, written by the workflows' bot (a person's look-alike is none), made since then (an old comment
 * edited lately is not new), and naming this test by its retry marker (an issue may record several tests). */
export const RECORDER_COMMENT = /^Passed only on its retry at \S+ \(\[run\]\(/;
export const showsRetry = (comment, title, since) => byRecorder(comment) && Date.parse(comment.created_at) >= since
  && RECORDER_COMMENT.test(String(comment.body ?? '')) && retriedTitle(comment.body) === title;
/** Whether the recorder commented on an issue about a test within 14 days. A read that fails shows nothing for this test
 * alone, so the other due tests are still handled. */
function recentlyRecorded(repo, number, title, now) {
  const since = now - READ_DAYS * DAY;
  try {
    const comments = ghLines(['api', '-X', 'GET', `repos/${repo}/issues/${number}/comments`, '-f', `since=${new Date(since).toISOString()}`, '-f', 'per_page=100', '--paginate', '--jq', COMMENT_JQ]);
    return comments.some(comment => showsRetry(comment, title, since));
  } catch (error) {
    console.log(`::warning::#${number}: its comments could not be read, so they show no retry of ${title} this run (${String(error.message).split('\n')[0]}).`);
    return false;
  }
}

/** Opens the issue of a test the quarantine takes that has none, at `priority:p0` and `ready-for-agent`, naming the ledger's
 * recordings of it. */
function openIssue(repo, item) {
  const fields = dueIssue({
    title: issueTitle(item.test),
    recordings: item.recordings,
    labels: ['flaky', 'priority:p0', 'ready-for-agent'],
    lead: `This test failed the merge-queue groups of pull requests ${refs(item.prs)} within ${WINDOW_HOURS} hours, and passed only on its retry ${item.recordings.length === 1 ? 'once' : `${item.recordings.length} times`} within ${READ_DAYS} days by the flaky test ledger, so the quarantine takes it until this issue's fix merges (docs/testing.md, "The quarantine", #2747, #2902).`,
  });
  // The recorder may open the same test's issue at the same time: the newer then gives way to the older, which the hold
  // below sets to priority:p0 and ready-for-agent.
  return openTestIssue(repo, fields);
}

/** The labels the issue of a quarantined test holds: open, `priority:p0` and `ready-for-agent`, without the ones that say it
 * waits or is lower. Returns whether it changed them. */
function holdIssue(repo, issue) {
  const found = ghJson(['api', `repos/${repo}/issues/${issue}`, '--jq', '{state, body, labels: [.labels[].name]}']);
  if (found.state === 'open' && found.labels.includes('priority:p0') && found.labels.includes('ready-for-agent')) return false;
  const labels = [...new Set([...found.labels.filter(name => name !== 'needs-info' && name !== 'needs-triage' && !name.startsWith('priority:')), 'priority:p0', 'ready-for-agent'])];
  // A reopen takes the one-time move's marker out, so a later close counts from its own time (#2960).
  const body = withoutMovedMarker(found.body);
  gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${issue}`, '-f', 'state=open', ...(body === undefined ? [] : ['-f', `body=${body}`]), ...labels.flatMap(name => ['-f', `labels[]=${name}`])]);
  return true;
}

function expire(env) {
  const repo = env.REPO;
  const stale = staleEntries(readList(), Date.now());
  if (stale.length === 0) { console.log(`No entry of ${FILE} is older than ${MAX_DAYS} days.`); return; }
  for (const { test, issue, since } of stale) {
    if (holdIssue(repo, issue)) {
      gh(['api', `repos/${repo}/issues/${issue}/comments`, '-f', `body=${test} has been quarantined from the merge queue since ${since}, more than ${MAX_DAYS} days (#2747). This issue is open at \`priority:p0\` and \`ready-for-agent\` again: its fix removes the entry in the same change, and the list may not become a second, weaker suite.`]);
    }
    console.log(`::error::${test} (#${issue}) has been quarantined since ${since}, more than ${MAX_DAYS} days.`);
  }
  process.exitCode = 1;
}

/** The commit at the tip of the base branch on origin, fetched only when the checkout lacks it. A depth-1 fetch of a commit
 * the checkout already holds (an edit's run after the merge, whose HEAD is that tip) makes it a shallow boundary, and the
 * next step of `check` then cannot read HEAD^1 (#3665). */
function baseTip(ref) {
  const line = git('ls-remote', 'origin', `refs/heads/${ref}`).trim();
  const sha = line.split('\t')[0];
  if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error(`origin has no branch ${ref}`);
  if (spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`]).status !== 0) git('fetch', '--no-tags', '--depth=1', 'origin', sha);
  return sha;
}

function checkPullRequest(env) {
  const after = readList();
  // The base the checkout was tested on: a pull request's checkout is a merge commit whose first parent is that base, so a
  // main that gained an entry since is not read as one this pull request removed. Without such a parent, the base branch's tip.
  const parents = spawnSync('git', ['rev-list', '--parents', '-n', '1', 'HEAD'], { encoding: 'utf8' }).stdout.trim().split(' ');
  let base = parents[1];
  if (parents.length !== 3) base = baseTip(env.BASE_REF);
  const show = spawnSync('git', ['show', `${base}:${FILE}`], { encoding: 'utf8' });
  // A base with no list yet (the pull request that adds it) has none to keep.
  const before = show.status === 0 ? parseList(show.stdout) : [];
  const problems = closureProblems({ before, after, closed: closedIssues(env.PR_BODY, { repo: env.REPO }) });
  for (const problem of problems) console.log(`::error::${problem}`);
  if (problems.length > 0) process.exitCode = 1;
  else console.log(`${FILE}: no quarantined test's issue is closed with its entry kept, and no entry is removed without its issue closed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const commands = { watch, expire, 'check-pr': checkPullRequest };
  if (process.argv[2] === 'summary') {
    const text = summary(readList());
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  } else if (commands[process.argv[2]]) {
    commands[process.argv[2]](process.env);
  } else {
    console.error(`usage: node scripts/quarantine.mjs ${['summary', ...Object.keys(commands)].join(' | ')}`);
    process.exit(2);
  }
}
