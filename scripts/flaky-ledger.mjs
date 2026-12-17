// The flaky test ledger (#2902). A browser test that passed only on its retry in a run on `main` or in the merge queue is a
// recording, and every recording is written here: one closed issue labelled `flaky-ledger`, one comment per run, readable by
// a person and kept for good. It is no open issue, so it is not in the work list: a test gets an issue of its own only when
// the ledger holds 3 of its recordings within 7 days, or when the quarantine takes it (scripts/flaky-record.mjs,
// scripts/quarantine.mjs; docs/testing.md, "Recording an unstable test").
//
// Two runs that record at once lose nothing: a recording is a new comment, and comments are only ever added. Two runs that
// find no ledger at once may each open one; the ledger is every issue with the label, so both are read. Each comment carries
// its recordings as JSON in an HTML comment, each with a key, so a recording written twice (a step run again) counts once.
// An issue keeps a limited number of comments, so a ledger with `ROLL_AT` of them is followed by a new one.
import { spawnSync } from 'node:child_process';

export const LEDGER_LABEL = 'flaky-ledger';
export const LEDGER_TITLE = 'Flaky test ledger: every browser test that passed only on its retry (#2902)';
/** The comments one ledger issue takes before the next run opens another. */
export const ROLL_AT = 2000;
/** GitHub refuses a comment over 65,536 characters; a run with many recordings is written as several comments. */
const COMMENT_LIMIT = 60_000;
export const DAY = 24 * 60 * 60 * 1000;
/** How far back the ledger is read: the quarantine's 14 days, which hold the recorder's 7. */
export const READ_DAYS = 14;
/** Who writes the ledger and the recorder's comments: the workflows' token. Anyone may comment on an issue, so a comment
 * counts as a run's only when this login wrote it; a person's look-alike shows no retry (#2960). */
export const RECORDER_LOGIN = 'github-actions[bot]';
/** The `--jq` that reads comments with their author, and the test of one a run wrote. */
export const COMMENT_JQ = '.[] | {body, created_at, login: .user.login}';
export const byRecorder = comment => comment?.login === RECORDER_LOGIN;

/** The `Fix closed: <time> at <commit> by #<pull request>` line flaky-shape.yml writes on a flaky issue its fix closed
 * (scripts/flaky-shape.mjs, `withStamp`): the commit is the merge on the default branch of the pull request that closed the
 * issue, which holds the fix (#3529, #3660). A stamp of before names no commit, or a commit with no pull request: the default
 * branch's tip when the stamp ran, which may be a later merge than the fix's (#3660), so its commit is not read.
 * It lives here, beside the other words both the recorder and the shape count read, so neither script imports the other's. */
export const STAMP_LINE = /^[ \t]*Fix closed:[ \t]*(\S+)(?:[ \t]+at[ \t]+([0-9a-f]{7,40})(?:[ \t]+by[ \t]+#(\d+))?)?[ \t]*$/im;
/** When an issue's fix closed it, as milliseconds, or undefined for an issue with no stamp. */
export function stampOf(body) {
  const time = Date.parse(body ? String(body).match(STAMP_LINE)?.[1] ?? '' : '');
  return Number.isNaN(time) ? undefined : time;
}
/** The merge that closed an issue, which holds its fix, or undefined for a stamp that names none or names only a commit
 * (#3529, #3660). */
export function stampCommitOf(body) {
  const found = body ? String(body).match(STAMP_LINE) : undefined;
  return found?.[2] && found[3] ? found[2] : undefined;
}

export const LEDGER_BODY = [
  `<!-- ${LEDGER_LABEL} -->`,
  'Each browser test that passed only on its retry in a run on `main` or in the merge queue is written here by the `flaky-record` job, one comment per run, with the run, each shard and the first line of the failure (#2902).',
  '',
  'A test gets an issue of its own, labelled `flaky` and `ready-for-agent`, when this ledger holds 3 of its recordings within 7 days, or when the merge-queue quarantine takes it; a test that already has an issue, open or closed, has that issue used. This issue stays closed so it is no work in the open list. The rules: docs/testing.md, "Recording an unstable test".',
].join('\n');

const marker = /<!-- flaky-ledger: (.*?) -->/gs;
/** JSON safe inside an HTML comment: no `<` or `>` outside a string, and inside one they are escaped. */
const embed = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
const code = text => `\`${String(text ?? '').replaceAll('`', "'")}\``;
const shortName = title => String(title).replace(/^Flaky browser test: /, '');
const when = at => new Date(at).toISOString().replace(/:\d\d\.\d+Z$/, ' UTC').replace('T', ' ');

/** One recording as a person reads it: when, where, which test and each shard's failure. */
export function recordingLines(entry) {
  const source = entry.from ? ` (moved from #${entry.from})` : '';
  return [
    `- ${when(entry.at)}, ${code(String(entry.sha ?? '').slice(0, 12))} ([run](${entry.run})): ${code(shortName(entry.title))}${source}`,
    ...(entry.shards ?? []).map(({ shard, failure }) => `  - shard ${shard}: ${code(failure)}`),
  ];
}

/** The comment bodies that write `entries`: a line for people and the recordings as JSON, split under GitHub's limit. */
export function ledgerComments(entries) {
  const bodies = [];
  let batch = [];
  const render = items => [`Passed only on its retry (${items.length} recording${items.length === 1 ? '' : 's'}):`, '', ...items.flatMap(recordingLines), '', `<!-- flaky-ledger: ${embed(items)} -->`, ''].join('\n');
  for (const entry of entries) {
    if (batch.length > 0 && render([...batch, entry]).length > COMMENT_LIMIT) { bodies.push(render(batch)); batch = []; }
    batch.push(entry);
  }
  if (batch.length > 0) bodies.push(render(batch));
  return bodies;
}

/** The recordings a ledger comment holds; a comment that holds none, or an unreadable one, holds nothing. */
export function entriesOf(body) {
  const found = [];
  for (const match of String(body ?? '').matchAll(marker)) {
    try {
      for (const entry of JSON.parse(match[1])) if (entry?.key && entry?.title && Number.isFinite(entry?.at)) found.push(entry);
    } catch { /* an edited comment that no longer parses is no recording */ }
  }
  return found;
}

/** Each recording once, by its key, oldest first. */
export function uniqueEntries(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

// ---- GitHub, through the `gh` on the PATH ----

export function gh(args) {
  const run = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 120_000 });
  if (run.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(' ')} failed: ${String(run.stderr || run.error?.message || '').trim()}`);
  return run.stdout;
}
export const ghLines = args => gh(args).split('\n').filter(Boolean).map(line => JSON.parse(line));

/** Every ledger issue, oldest first. */
function ledgers(repo) {
  return ghLines(['api', '-X', 'GET', `repos/${repo}/issues`, '-f', `labels=${LEDGER_LABEL}`, '-f', 'state=all', '-f', 'per_page=100', '--paginate', '--jq', '.[] | select(.pull_request == null) | {number, comments, updated_at}'])
    .sort((a, b) => a.number - b.number);
}

/** The recordings of the last `days` days, from every ledger issue a comment reached in that time. */
export function readLedger(repo, { now = Date.now(), days = READ_DAYS } = {}) {
  const since = new Date(now - days * DAY).toISOString();
  const entries = [];
  for (const ledger of ledgers(repo)) {
    if (!(Date.parse(ledger.updated_at) >= Date.parse(since))) continue;
    const comments = ghLines(['api', '-X', 'GET', `repos/${repo}/issues/${ledger.number}/comments`, '-f', `since=${since}`, '-f', 'per_page=100', '--paginate', '--jq', COMMENT_JQ]);
    for (const comment of comments.filter(byRecorder)) entries.push(...entriesOf(comment.body));
  }
  return uniqueEntries(entries).filter(entry => entry.at >= now - days * DAY);
}

/** Opens a ledger issue, closed at once so it is no open work. The label is made first; one that exists already is no fault. */
function openLedger(repo) {
  try {
    gh(['api', `repos/${repo}/labels`, '-f', `name=${LEDGER_LABEL}`, '-f', 'color=ededed', '-f', 'description=The one closed issue the flaky-test recorder writes every recording to (#2902)']);
  } catch { /* it exists already */ }
  const number = Number(gh(['api', `repos/${repo}/issues`, '-f', `title=${LEDGER_TITLE}`, '-f', `body=${LEDGER_BODY}`, '-f', `labels[]=${LEDGER_LABEL}`, '--jq', '.number']).trim());
  gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${number}`, '-f', 'state=closed', '-f', 'state_reason=not_planned', '--jq', '.number']);
  console.log(`Opened the flaky test ledger, #${number}.`);
  return number;
}

/** Writes the recordings to the newest ledger with room, opening one when there is none. Returns the ledger's number. */
export function writeLedger(repo, entries) {
  const room = ledgers(repo).filter(ledger => ledger.comments < ROLL_AT).at(-1);
  const number = room?.number ?? openLedger(repo);
  if (entries.length === 0) return number;
  for (const body of ledgerComments(entries)) gh(['api', `repos/${repo}/issues/${number}/comments`, '-f', `body=${body}`, '--jq', '.html_url']);
  console.log(`Wrote ${entries.length} recording${entries.length === 1 ? '' : 's'} to the flaky test ledger, #${number}.`);
  return number;
}
