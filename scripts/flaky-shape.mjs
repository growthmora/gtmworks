// The shape of a flaky issue (#2757, spec #2749). Each `flaky` issue carries a `Shape:` line naming the kind of fault behind
// the test: the recorder writes `Shape: unknown`, the pull request that closes the issue sets it, `check` fails a closing
// pull request that leaves it unknown, and a shape set on 3 flaky issues closed within 14 days opens one `priority:p0`
// design issue asking for that shape's source to be fixed, instead of a fourth fix in a fourth place. The shapes, each with
// its example, and the rules: docs/testing.md, "The shape of a flaky issue". A cause that fits none of the six is set as
// `Shape: other: <the cause it found, in one line>` (#2891, #2902): `check` accepts `other` only with its cause, and `other`
// counts toward no design issue.
//
//   node scripts/flaky-shape.mjs set <issue> "<shape>"
//       reads the issue, sets its `Shape:` line (the way a closing pull request sets it); needs GH_TOKEN and REPO
//   node scripts/flaky-shape.mjs check-pr   (`check`, on a pull request) reads PR_BODY and REPO; reads each `flaky` issue the
//                                           body closes once; fails when one leaves its shape unknown
//   node scripts/flaky-shape.mjs stamp      (flaky-shape.yml, on `issues: closed`) stamps the closed issue, if it has a shape, with
//                                           the time its fix closed it
//   node scripts/flaky-shape.mjs count      (flaky-shape.yml, after the stamp, one at a time) counts the shapes of the stamped
//                                           issues whose test last failed within 14 days and opens the design issue of a
//                                           shape that reached 3, or adds to its open one
//   node scripts/flaky-shape.mjs backfill   (flaky-shape.yml) gives every open `flaky` issue with no `Shape:` line `Shape: unknown`
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { COMMENT_JQ, STAMP_LINE as stampLine, byRecorder, readLedger, stampCommitOf, stampOf } from './flaky-ledger.mjs';
import { recordingIssue } from './flaky-record.mjs';
import { closedIssues } from './flaky-repeat.mjs';

/** The shapes a flaky fault has, each with its example from the spec (#2749), the source that makes it and what a design
 * issue asks for. `unknown` is what the recorder writes; it is no shape and never counted. */
export const SHAPES = [
  {
    name: 'several reads',
    meaning: "several reads of one screen's state land in any order, and the last one wins",
    example: "the newest page's read drops a card the older page's read drew (#2372); Settings › Apps reads the Company's apps twice per open (#2634)",
    source: "one owner for the screen's state: every read goes through one store, each answer carries the order of the read that asked for it, and an answer older than what the store holds never replaces it",
  },
  {
    name: 'socket order',
    meaning: "the chat socket's frames arrive in an order the page did not expect",
    example: "a Turn's end arrives before its send is answered, so the message thinks for ever (#1759, #1795)",
    source: "a Turn named before its send leaves the page: a key the server carries on every frame of that Turn, so its Steps, its end and its row find each other in whatever order they arrive",
  },
  {
    name: 'render or timer',
    meaning: 'a React render or timer fault',
    example: "callbacks rebuilt on every render feed the live store until React's update limit (#2225); a timer starts before the frame that shows it (#1959)",
    source: "React's own rules enforced by the lint and the React Compiler steadying callbacks, so a hook with wrong dependencies fails in seconds",
  },
  {
    name: 'test wait',
    meaning: 'the test waits on time or a count, not on an event',
    example: 'a fixed step count; a port worked out from another port',
    source: 'a settled signal: a region that loads says when it is done (`aria-busy`), an element in motion is measured once its motion has ended (`motionEnded`), a file goes to a composer only once it is free (tests/composer-files.ts), and tests wait on those shared waits, never on a timeout, a step count or a copy of their own',
  },
  {
    name: 'acted before ready',
    meaning: 'the test acted on a control the server drew before the page had wired it, and the act was lost',
    example: "a click on a Settings › Models row's head before React hydrated it (#2720, #3271, #3275); a top-bar press before page/menus.js wired the button (#3091)",
    source: "a wired signal: the page says when its controls have their handlers (`data-wired`, and React's own mark on each), and every act of a test waits on it (tests/wired.ts), so no spec has to remember to",
  },
  {
    name: 'CI',
    meaning: 'CI itself',
    example: "a cache that pushes `main`'s entry out; a file written into the checkout",
    source: 'the workflow or script that makes the fault, so that CI stops producing it',
  },
];

export const UNKNOWN = 'unknown';
/** A cause that fits none of the six: written `other: <the cause, in one line>`, never counted toward a design issue. */
export const OTHER = 'other';
export const OTHER_FORM = 'other: <the cause it found, in one line>';
export const SHAPE_NAMES = SHAPES.map(shape => shape.name);
/** What a closing pull request may set the shape to. */
const CHOICES = `${SHAPE_NAMES.map(name => `"${name}"`).join(', ')}, or "${OTHER_FORM}" when the cause fits none of them`;

/** The days a shape is counted over, how many issues of it ask for a design issue, and the label that makes it first. */
export const WINDOW_DAYS = 14;
export const THRESHOLD = 3;
export const DESIGN_LABELS = ['priority:p0'];
const DAY = 24 * 60 * 60 * 1000;

const shapeLine = /^[ \t]*Shape:[ \t]*(.*?)[ \t]*$/im;

const otherLine = /^other[ \t]*:[ \t]*(\S.*?)[ \t]*$/i;

/** The shape an issue's body names: one of `SHAPE_NAMES`, `other` when it is written `other: <cause>` with a cause, or
 * `unknown` when the line is missing, empty, names none of them (a shape of another spelling is no shape), or is `other`
 * with no cause. Case and spacing do not matter. */
export function shapeOf(body) {
  const line = String(body ?? '').match(shapeLine)?.[1] ?? '';
  if (otherLine.test(line)) return OTHER;
  const written = line.toLowerCase().replace(/\s+/g, ' ');
  return SHAPES.find(shape => shape.name.toLowerCase() === written)?.name ?? UNKNOWN;
}

/** The cause an `other` shape names, or undefined. */
export function causeOf(body) {
  return String(body ?? '').match(shapeLine)?.[1].match(otherLine)?.[1];
}

/** Whether the line is `other` with no cause after it: the one form `check` names back. */
export function bareOther(body) {
  return /^other[ \t]*:?[ \t]*$/i.test(String(body ?? '').match(shapeLine)?.[1] ?? '-');
}

/** The body with its `Shape:` line set to `shape`, added after the first paragraph when it has none. A name that is not a
 * shape (or `unknown`, or `other: <cause>` on one line) is refused. */
export function withShape(body, shape) {
  const other = String(shape).match(otherLine);
  if (other && /[\r\n]/.test(other[1])) throw new Error(`the cause of "other" is one line: ${OTHER_FORM}`);
  if (!other && shape !== UNKNOWN && !SHAPE_NAMES.includes(shape)) throw new Error(`"${shape}" is not a shape: it is one of ${CHOICES}`);
  const line = other ? `${OTHER}: ${other[1]}` : shape;
  const text = String(body ?? '');
  if (shapeLine.test(text)) return text.replace(shapeLine, () => `Shape: ${line}`);
  const [first, ...rest] = text.split(/\n\s*\n/);
  return [first, `Shape: ${line}`, ...rest].filter(part => part !== '').join('\n\n');
}

/** The body with the time its fix closed it, the line the count reads (a reopened and closed issue is counted from its last
 * close), and, when it is known, the merge of the pull request that closed it (`{ commit, pr }`, `closingMerge`), which the
 * recorder holds a later recording to (#3529, #3660). */
export function withStamp(body, closedAt, merge) {
  const text = String(body ?? '');
  const line = `Fix closed: ${closedAt}${merge?.commit && merge?.pr ? ` at ${merge.commit} by #${merge.pr}` : ''}`;
  return stampLine.test(text) ? text.replace(stampLine, line) : `${text.replace(/\s+$/, '')}\n\n${line}\n`;
}

/** How long before an issue's close the pull request that closed it merged, at most. */
export const MERGE_BEFORE_CLOSE_MS = 2 * 60 * 1000;
/** How long after the close its merge may read, at most: the merge's time and the close's are two clocks. */
export const MERGE_AFTER_CLOSE_MS = 5 * 1000;
const mergeTitle = pr => new RegExp(`(?:\\(#${pr}\\)\\s*$|^Merge pull request #${pr}\\b)`);

/** The merge that closed issue `number` at `closedAt`, as `{ commit, pr }`, or undefined when the evidence does not name one
 * for sure (#3660). The default branch's tip when the stamp runs is not it: another pull request may have merged the same
 * second. GitHub's close event names no commit, so the evidence is the issue's timeline (`references`, each a pull request
 * that mentions it: `{ number, repo, body, merged_at }`) and the default branch's commits (`commits`, newest first,
 * `{ sha, title }`): the one pull request of this repository whose body closes the issue and that merged just before this
 * close, and its one commit whose title names it (a squash merge's `… (#n)`). A close by a person with no such merge, two
 * such pull requests, or a commit not found, is uncertain, and the stamp then names the time only. */
export function closingMerge({ number, closedAt, references = [], commits = [], repo }) {
  return mergeOf(closingPullRequest({ number, closedAt, references, repo }), commits);
}

/** Pull request `pr`'s one commit among `commits` (`{ sha, title }`), as `{ commit, pr }`, or undefined. */
export function mergeOf(pr, commits = []) {
  if (pr === undefined) return undefined;
  const found = commits.filter(commit => /^[0-9a-f]{40}$/.test(commit.sha ?? '') && mergeTitle(pr).test(commit.title ?? ''));
  return found.length === 1 ? { commit: found[0].sha, pr } : undefined;
}

/** The one pull request of this repository whose body closes issue `number` and that merged just before `closedAt`, among
 * the pull requests that mention it (`references`), or undefined for none or several. */
export function closingPullRequest({ number, closedAt, references = [], repo }) {
  const closed = Date.parse(closedAt);
  if (!Number.isFinite(closed)) return undefined;
  const prs = new Set(references
    .filter(item => !repo || !item.repo || item.repo.toLowerCase() === repo.toLowerCase())
    .filter(item => {
      const merged = Date.parse(item.merged_at ?? '');
      return Number.isFinite(merged) && merged <= closed + MERGE_AFTER_CLOSE_MS && closed - merged <= MERGE_BEFORE_CLOSE_MS;
    })
    .filter(item => closedIssues(item.body, { repo }).includes(Number(number)))
    .map(item => Number(item.number)));
  return prs.size === 1 ? [...prs][0] : undefined;
}

/** The recorder's own words for a recording: its comment on a test's open issue starts so, and each recording it lists (an
 * issue's "recordings that made it due", a comment that readies it) is a line that starts with its time
 * (scripts/flaky-ledger.mjs, `recordingLines`). */
const RECORDING_COMMENT = /^Passed only on its retry at /;
const RECORDING_LINE = /^- (\d{4}-\d\d-\d\d \d\d:\d\d) UTC, /gm;

/** When an issue's test last failed: its newest recording, from the recorder's comments (`{ body, created_at, login }`), the
 * recordings its body and the recorder's comments list, and its tests' entries in the flaky test ledger (`entries`, each
 * `{ at }`: the recorder writes the ledger first and only warns when its comment on the issue fails, #3113), as
 * milliseconds; undefined when it has none. */
export function lastFailedAt({ body, comments = [], entries = [] }) {
  const own = comments.filter(byRecorder);
  const times = [
    ...entries.map(entry => entry.at),
    ...own.filter(comment => RECORDING_COMMENT.test(comment.body ?? '')).map(comment => Date.parse(comment.created_at)),
    ...[body, ...own.map(comment => comment.body)].flatMap(text => [...String(text ?? '').matchAll(RECORDING_LINE)].map(match => Date.parse(`${match[1].replace(' ', 'T')}:00Z`))),
  ].filter(Number.isFinite);
  return times.length > 0 ? Math.max(...times) : undefined;
}

/** The ledger entries of the tests an issue records: each entry goes to the issue that records its test, by the recorder's own
 * rule (`recordingIssue`: its title, or an issue's "## Also records" list), among every flaky issue, open and closed, as the
 * recorder reads them: an issue left out could hand its test's entries to another. */
export function ledgerOf(issue, entries, issues) {
  return entries.filter(entry => recordingIssue(entry.title, issues) === issue.number);
}

/** When an issue's fix closed it (scripts/flaky-ledger.mjs, beside the line it reads). */
export { stampCommitOf, stampOf };

/** The flaky issues a pull request body closes that leave the shape unknown, from the issues as read (number, title, labels,
 * body). An issue that is not flaky is none of this check's business. */
export function unknownShapes(body, issues, options) {
  const closed = new Set(closedIssues(body, options));
  return issues
    .filter(issue => closed.has(issue.number) && !issue.pull_request && (issue.labels ?? []).includes('flaky'))
    .filter(issue => shapeOf(issue.body) === UNKNOWN)
    .map(issue => issue.number)
    .sort((a, b) => a - b);
}

/** The message for each issue a closing pull request leaves with its shape unknown: it names every shape, and the command
 * that sets one. An issue set to `other` with no cause (from `issues`, as read) is told the form `other` takes. */
export function shapeMessages(numbers, issues = []) {
  const bare = new Set(issues.filter(issue => bareOther(issue.body)).map(issue => issue.number));
  const how = number => `with \`node scripts/flaky-shape.mjs set ${number} "<shape>"\` (docs/testing.md, "The shape of a flaky issue"), then push or edit this pull request so the check reads it again.`;
  return numbers.map(number => bare.has(number)
    ? `#${number} is a flaky issue this pull request closes, and its shape is "other" with no cause. Write it as "Shape: ${OTHER_FORM}", ${how(number)}`
    : `#${number} is a flaky issue this pull request closes, and its shape is unknown. Set it to the shape of the fault you fixed, one of ${CHOICES}, ${how(number)}`);
}

const marker = shape => `<!-- flaky-shape: ${shape} -->`;
const markerOf = body => String(body ?? '').match(/<!-- flaky-shape: (.+?) -->/)?.[1];
/** The issue numbers a design issue's list names, `- #n` a line. */
const named = body => [...String(body ?? '').matchAll(/^[-*]\s+#(\d+)\b/gm)].map(match => Number(match[1]));

/** When a stamped issue counts: when its test last failed (`failedAt`, its last recording), else its stamp. A pull request
 * that only proved an earlier fix held closes an issue long after its test last failed (#2982, #3060, #3073, #3086, #3093
 * and #2780 on 2026-12-12), so the time of that close says nothing of when the shape was met (#2927). */
export const countedAt = issue => issue.failedAt ?? stampOf(issue.body);

/** Whether a design issue's close fixed its shape's source: closed as completed, or as a duplicate (triage's close of a source
 * built under another issue: #2848, a duplicate of #2753). A close as not planned fixed nothing, so it moves no count. */
export const fixedSource = design => design.state === 'closed' && (design.state_reason === 'completed' || design.state_reason === 'duplicate');

/** What one close does to the design issues, from the flaky issues of the last 14 days as read (number, title, body, labels,
 * state, and `failedAt`, when their test last failed) and the design issues as read (number, state, state_reason, body,
 * closed_at):
 *  - the issues of the same shape with a stamp and a shape set, whose test last failed inside 14 days (`countedAt`) and
 *    after the newest design issue of the shape closed as its source fixed (`fixedSource`), are the shape's runs: a test
 *    that last failed before that close had its fault before the shape's source was fixed (#2927);
 *  - a shape with an open design issue adds the runs it does not name yet to it, so a fourth issue adds to the one and opens
 *    no other;
 *  - a shape with none open opens one when 3 or more of its runs are named by none of its design issues yet, naming them.
 *    A design issue closed as its source fixed has had its fix: the runs it named do not count again, under any shape they
 *    are set to since; one of another shape still open, or closed as not planned, leaves them to count.
 * Returns `[{ shape, action: 'open' | 'add', issues: [number], design?: number }]`. */
export function designPlan({ flaky, designs, now }) {
  const plans = [];
  for (const shape of SHAPE_NAMES) {
    const mine = designs.filter(design => markerOf(design.body) === shape);
    const open = mine.filter(design => design.state === 'open').sort((a, b) => a.number - b.number)[0];
    // The shape's own design issues name its counted runs, open or closed.
    const counted = new Set(mine.flatMap(design => named(design.body)));
    // A design issue of another shape closed as its source fixed (`fixedSource`) had the fix of the runs it named: one moved
    // to a shape made later since (#3226 moved #2720, #3271, #3275 and #3091 from `test wait` to `acted before ready`) does
    // not count here for a failure before that close, and counts for one after it, a recurrence the fix did not end. One
    // still open, or closed as not planned, fixed nothing yet, so a run it named counts here.
    const fixedElsewhere = new Map();
    for (const design of designs.filter(design => markerOf(design.body) !== shape && fixedSource(design))) {
      const closedAt = Date.parse(design.closed_at ?? '');
      for (const number of named(design.body)) fixedElsewhere.set(number, Math.max(fixedElsewhere.get(number) ?? -Infinity, Number.isFinite(closedAt) ? closedAt : Infinity));
    }
    const fixedAt = Math.max(-Infinity, ...mine.filter(fixedSource).map(design => Date.parse(design.closed_at ?? '')).filter(Number.isFinite));
    const stamped = flaky
      .filter(issue => shapeOf(issue.body) === shape && stampOf(issue.body) !== undefined)
      .filter(issue => { const at = countedAt(issue); return now - at <= WINDOW_DAYS * DAY && at <= now + DAY && at > fixedAt && !(at <= (fixedElsewhere.get(issue.number) ?? -Infinity)); })
      .map(issue => issue.number)
      .sort((a, b) => a - b);
    if (open) {
      // Against every design issue, the closed ones too: an issue a finished design issue named has had its fix.
      const fresh = stamped.filter(number => !counted.has(number));
      if (fresh.length > 0) plans.push({ shape, action: 'add', design: open.number, issues: fresh });
    } else {
      const fresh = stamped.filter(number => !counted.has(number));
      if (fresh.length >= THRESHOLD) plans.push({ shape, action: 'open', issues: fresh });
    }
  }
  return plans;
}

const day = at => new Date(at).toISOString().slice(0, 10);
const listLine = issue => {
  const when = [...(issue.failedAt ? [`last failed ${day(issue.failedAt)}`] : []), ...(stampOf(issue.body) ? [`fix closed ${day(stampOf(issue.body))}`] : [])];
  return `- #${issue.number} ${String(issue.title).replace(/^Flaky browser test: /, '')}${when.length > 0 ? ` (${when.join(', ')})` : ''}`;
};

/** The title, body and labels of the design issue of a shape that reached 3, naming its issues. */
export function designIssue(shape, issues) {
  const entry = SHAPES.find(item => item.name === shape);
  return {
    title: `design: fix the source of the "${shape}" flaky shape instead of a fourth fix (#2749)`,
    labels: DESIGN_LABELS,
    body: [
      marker(shape),
      `Parent spec: #2749.`,
      '',
      `${issues.length} flaky issues of the shape **${shape}** (${entry.meaning}) were closed within ${WINDOW_DAYS} days (#2757). Each was fixed one test at a time and the shape came back in a new place, so this asks for the shape's source to be fixed instead of a fourth fix in a fourth place.`,
      '',
      `What the spec asks for at this source: ${entry.source}.`,
      '',
      `An example of the shape: ${entry.example}.`,
      '',
      'The issues, each closed with this shape set (a later one of the shape is added to this list, not opened as another issue):',
      '',
      ...issues.map(listLine),
      '',
    ].join('\n'),
  };
}

/** The body of an open design issue with `issues` added to its list. */
export function withDesignIssues(body, issues) {
  const lines = issues.map(listLine);
  return `${String(body ?? '').replace(/\s+$/, '')}\n${lines.join('\n')}\n`;
}

// ---- GitHub ----

const gh = args => {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 });
  if (result.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed: ${(result.stderr || result.error?.message || '').trim()}`);
  return result.stdout;
};
const ghLines = args => gh(args).split('\n').filter(Boolean).map(line => JSON.parse(line));
const issueFields = '{number, title, body, state, state_reason, closed_at, labels: [.labels[].name], pull_request: (.pull_request // null)}';
/** Sets an issue's body. */
const patchBody = (repo, number, body) => gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${number}`, '-f', `body=${body}`, '--jq', '.number']);
/** Every issue (never a pull request) of a listing, read as `issueFields`; `filter` is more jq, `params` the query. */
const listIssues = (repo, params, filter = 'true') => ghLines(['api', '-X', 'GET', `repos/${repo}/issues`, ...Object.entries({ ...params, per_page: 100 }).flatMap(([key, value]) => ['-f', `${key}=${value}`]), '--paginate', '--jq', `.[] | select(.pull_request == null and (${filter})) | ${issueFields}`]);

function readIssue(repo, number) {
  const read = spawnSync('gh', ['api', `repos/${repo}/issues/${number}`, '--jq', issueFields], { encoding: 'utf8', timeout: 120_000 });
  // A number that is no issue here closes nothing on GitHub either; any other failure fails the read, never passes it.
  if (read.status !== 0 && /HTTP 404/.test(read.stderr)) return null;
  if (read.status !== 0) throw new Error(`reading #${number} failed: ${(read.stderr || read.error?.message || '').trim()}`);
  return JSON.parse(read.stdout);
}

function checkPullRequest(env) {
  const numbers = closedIssues(env.PR_BODY, { repo: env.REPO });
  const issues = numbers.map(number => readIssue(env.REPO, number)).filter(Boolean);
  const unknown = unknownShapes(env.PR_BODY, issues, { repo: env.REPO });
  for (const message of shapeMessages(unknown, issues)) console.log(`::error::${message}`);
  if (unknown.length > 0) process.exitCode = 1;
  else console.log('No flaky issue this pull request closes leaves its shape unknown.');
}

function setShape(env, [number, shape]) {
  if (!/^\d+$/.test(number ?? '') || !shape) throw new Error(`usage: node scripts/flaky-shape.mjs set <issue> "<shape>" (one of ${CHOICES})`);
  const issue = readIssue(env.REPO, number);
  if (!issue || !issue.labels.includes('flaky')) throw new Error(`#${number} is no flaky issue`);
  const body = withShape(issue.body, shape);
  if (body !== issue.body) patchBody(env.REPO, number, body);
  console.log(`#${number}: Shape: ${shape}`);
}

function backfill(env) {
  const open = listIssues(env.REPO, { labels: 'flaky', state: 'open' });
  const missing = open.filter(issue => !shapeLine.test(issue.body ?? ''));
  for (const issue of missing) {
    patchBody(env.REPO, issue.number, withShape(issue.body, UNKNOWN));
    console.log(`#${issue.number}: Shape: ${UNKNOWN}`);
  }
  console.log(`${missing.length} of ${open.length} open flaky issues were given Shape: ${UNKNOWN}.`);
}

/** The merge that closed the issue of a close event (`closingMerge`), read from GitHub with the job's own token: the issue's
 * timeline (`issues`) and the default branch's commits (`contents`). Undefined when a read fails, so the stamp names the time
 * only. */
function readClosingMerge(env, number, closedAt) {
  try {
    const references = ghLines(['api', `repos/${env.REPO}/issues/${number}/timeline`, '-X', 'GET', '-f', 'per_page=100', '--paginate', '--jq', '.[] | select(.event == "cross-referenced" and .source.issue.pull_request != null) | {number: .source.issue.number, repo: .source.issue.repository.full_name, body: .source.issue.body, merged_at: .source.issue.pull_request.merged_at}']);
    // A close no pull request made for sure reads no commits.
    const pr = closingPullRequest({ number, closedAt, references, repo: env.REPO });
    if (pr === undefined) return undefined;
    // The newest 100 commits from the tip: the stamp runs within minutes of the close, and a merge further back is not found,
    // so the stamp names the time alone.
    const tip = /^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') ? ['-f', `sha=${env.GITHUB_SHA}`] : [];
    const commits = ghLines(['api', '-X', 'GET', `repos/${env.REPO}/commits`, ...tip, '-f', 'per_page=100', '--jq', '.[] | {sha, title: (.commit.message | split("\n")[0])}']);
    return mergeOf(pr, commits);
  } catch (error) {
    console.log(`::warning::could not read which merge closed #${number}, so its stamp names the time only: ${error.message.split('\n')[0]}`);
    return undefined;
  }
}

/** Stamps the issue of a close event with the time its fix closed it and the merge that closed it. It reads the issue again
 * first, so an edit made since the event is kept, and it counts nothing: stamping needs no lock and a count run reads every
 * stamp (below). A close older than the issue's stamp leaves it: its event came late, after a later close stamped. */
function stamp(env) {
  const { issue: event } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const issue = readIssue(env.REPO, event.number);
  if (!issue || shapeOf(issue.body) === UNKNOWN) { console.log(`#${event.number} closed with its shape unknown: it counts toward no shape.`); return; }
  // The stamp is the issue's own record of this close: a later reopen (the recorder's, when the fix did not hold, #2902)
  // takes GitHub's own closed time away, and the count still reads it.
  const was = stampOf(issue.body);
  if (was !== undefined && was > Date.parse(event.closed_at)) { console.log(`#${issue.number}: a later close stamped it already, so this close at ${event.closed_at} leaves it.`); return; }
  const merge = readClosingMerge(env, issue.number, event.closed_at);
  const stamped = withStamp(issue.body, event.closed_at, merge);
  if (stamped !== issue.body) patchBody(env.REPO, issue.number, stamped);
  console.log(`#${issue.number}: Shape: ${shapeOf(issue.body)}, fix closed ${event.closed_at}${merge ? ` at ${merge.commit} by #${merge.pr}` : ', no merge found for sure, so by time only'}.`);
}

/** Counts the shapes of the last 14 days from every stamp and opens the design issue of a shape that reached 3, or adds to its
 * open one. It reads no event, so a run that GitHub dropped from the queue loses nothing: the next one counts the same. Each
 * stamped issue of a shape inside the window is read for when its test last failed: its recorder comments and its tests'
 * entries in the flaky test ledger, read for the count's 14 days (`WINDOW_DAYS`). A ledger that cannot be read fails
 * the count, which decides nothing then; the next close's count reads it again. */
function count(env) {
  const now = Date.now();
  // Every flaky issue, open and closed, so each ledger entry finds the issue the recorder gives it (`ledgerOf`); an issue
  // stamped or failed outside the 14 days counts toward nothing (`designPlan`).
  const every = listIssues(env.REPO, { labels: 'flaky', state: 'all' });
  const entries = readLedger(env.REPO, { now, days: WINDOW_DAYS });
  const flaky = every.flatMap(issue => {
    // An issue closed as a duplicate gives its test to the issue it duplicates (`recordingIssue`), so the ledger's retries
    // date that one: the duplicate sits out, and one problem is one vote (CodeRabbit's review of #3165, #3179). It stays in
    // `every`, which `ledgerOf` maps the entries against.
    if (issue.state === 'closed' && issue.state_reason === 'duplicate') return [];
    const stamp = stampOf(issue.body);
    if (!SHAPE_NAMES.includes(shapeOf(issue.body)) || stamp === undefined) return [issue];
    // An issue stamped before the window is still read when the ledger holds a retry of its test inside it: a reopened
    // issue whose fix did not hold is dated by its newest failure, not its old stamp (#3113, #3179).
    const mine = ledgerOf(issue, entries, every);
    if (now - stamp > WINDOW_DAYS * DAY && mine.length === 0) return [issue];
    // An issue whose comments cannot be read sits out this count: neither its body nor its stamp may date it on evidence the
    // count never read (CodeRabbit's review of #3105). The count goes on for every other issue.
    let comments;
    try { comments = ghLines(['api', `repos/${env.REPO}/issues/${issue.number}/comments`, '--paginate', '--jq', COMMENT_JQ]); }
    catch (error) {
      console.log(`::warning::could not read the comments of #${issue.number}, so it sits out this count: ${error.message.split('\n')[0]}`);
      return [];
    }
    const failedAt = lastFailedAt({ body: issue.body, comments, entries: mine });
    return [failedAt === undefined ? issue : { ...issue, failedAt }];
  });
  // A design issue keeps its marker, not its label: triage moves a priority, so each priority is read.
  const marked = '(.body // "") | contains("<!-- flaky-shape: ")';
  const designs = [...new Map(['priority:p0', 'priority:p1', 'priority:p2'].flatMap(labels => listIssues(env.REPO, { labels, state: 'all' }, marked)).map(item => [item.number, item])).values()];
  const byNumber = new Map(flaky.map(item => [item.number, item]));
  const plans = designPlan({ flaky, designs, now });
  if (plans.length === 0) console.log('No shape reached 3 issues within 14 days that no design issue names.');
  for (const plan of plans) {
    const issues = plan.issues.map(number => byNumber.get(number));
    if (plan.action === 'add') {
      const design = designs.find(item => item.number === plan.design);
      patchBody(env.REPO, plan.design, withDesignIssues(design.body, issues));
      gh(['api', `repos/${env.REPO}/issues/${plan.design}/comments`, '-f', `body=The shape came back: ${plan.issues.map(number => `#${number}`).join(', ')} ${plan.issues.length === 1 ? 'was' : 'were'} closed with Shape: ${plan.shape}, so ${plan.issues.length === 1 ? 'it is' : 'they are'} added to the list above and no other issue is opened (#2757).`, '--jq', '.html_url']);
      console.log(`Added ${plan.issues.map(number => `#${number}`).join(', ')} to #${plan.design} (${plan.shape}).`);
    } else {
      const fields = designIssue(plan.shape, issues);
      const url = gh(['api', `repos/${env.REPO}/issues`, '-f', `title=${fields.title}`, '-f', `body=${fields.body}`, ...fields.labels.flatMap(label => ['-f', `labels[]=${label}`]), '--jq', '.html_url']).trim();
      console.log(`Opened ${url} for the shape ${plan.shape}: ${plan.issues.map(number => `#${number}`).join(', ')}.`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...rest] = process.argv.slice(2);
  const commands = { 'check-pr': checkPullRequest, stamp, count, backfill, set: setShape };
  if (commands[command]) commands[command](process.env, rest);
  else {
    console.error(`usage: node scripts/flaky-shape.mjs ${Object.keys(commands).join(' | ')}`);
    process.exit(2);
  }
}
