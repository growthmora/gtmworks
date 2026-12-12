// The one-time move of the open flaky issues to the ledger (#2902). Until the ledger, the recorder opened an issue for a test
// the first time it passed only on its retry, and those issues piled up in the open list waiting for a triage round. Each
// open `flaky` issue that no `ready-for-agent`, `ready-for-human` or `priority:*` label holds has its recordings of the last
// 14 days written to the flaky test ledger (scripts/flaky-ledger.mjs), then closes as not planned with one comment saying
// where they went, so no shape count reads the close as a fix. An issue whose test the ledger then shows due (3 recordings
// within 7 days) moves to `ready-for-agent` instead. Its close is marked, so the recordings it moved still count, and the same
// issue reopens when its test is due (scripts/flaky-record.mjs).
//
// A second run changes nothing: a moved issue is closed or held, a recording is keyed by its run and test, as the recorder keys it, so it is
// written once, and an issue that already has the move's comment gets no second one.
//
//   node scripts/flaky-move.mjs   (flaky-move.yml, once when it lands on main, and on demand) needs GH_TOKEN and REPO
import { pathToFileURL } from 'node:url';
import { DAY, READ_DAYS, gh, ghLines, readLedger, writeLedger } from './flaky-ledger.mjs';
import { DUE_COUNT, DUE_DAYS, flakyIssues, isHeld, issuePlans, movedMarker, planComment, readyLabels, recordingKey } from './flaky-record.mjs';

const COMMENT_MARK = '<!-- flaky-ledger-moved -->';
const recordingComment = /^Passed only on its retry at (\S+) \(\[run\]\(([^)\s]+)\)\):/;

/** The recordings an issue's comments hold from the last 14 days, as the ledger keeps them: the comment the recorder added
 * for each run, `Passed only on its retry at <sha> ([run](<url>)):` and a line per shard. They are the issue's own test's. */
export function issueRecordings(issue, comments, now) {
  const found = [];
  for (const comment of comments) {
    const head = String(comment.body ?? '').match(recordingComment);
    const at = Date.parse(comment.created_at);
    if (!head || !(now - at <= READ_DAYS * DAY)) continue;
    const shards = [...String(comment.body).matchAll(/^- shard (\S+): `(.*)`$/gm)].map(([, shard, failure]) => ({ shard, failure }));
    found.push({ key: recordingKey(head[2], issue.title), title: issue.title, at, sha: head[1], run: head[2], shards, from: issue.number });
  }
  return found;
}

/** The comment an issue closes with. */
export function movedComment({ count, ledger }) {
  return [
    `A flaky test's first recordings now go to one ledger, and an issue opens only when there is work (#2902). ${count === 0 ? 'This issue held no recording of the last 14 days' : `This issue's ${count} recording${count === 1 ? '' : 's'} of the last 14 days ${count === 1 ? 'was' : 'were'} written`} to the flaky test ledger (#${ledger}), where ${count === 1 ? 'it counts' : 'they count'} as before, so it closes as not planned: no watch or shape count reads this close as a fix.`,
    '',
    `If its test passes only on its retry ${DUE_COUNT} times within ${DUE_DAYS} days, this same issue reopens as \`ready-for-agent\` with those recordings (docs/testing.md, "Recording an unstable test").`,
    '',
    COMMENT_MARK,
  ].join('\n');
}

/** Which open flaky issues the move closes (none holds them) and which it readies (the ledger shows their test due), from every
 * flaky issue, the open ones' recordings and the ledger as read. */
export function movePlan({ issues, ledger, moved, now }) {
  const unheld = issues.filter(issue => issue.state === 'open' && !isHeld(issue.labels ?? []));
  const known = new Set(ledger.map(entry => entry.key));
  const entries = [...ledger, ...moved.filter(entry => !known.has(entry.key))];
  const ready = new Map(issuePlans({ entries, issues, now }).filter(plan => plan.action === 'ready').map(plan => [plan.issue, plan]));
  return {
    write: moved.filter(entry => !known.has(entry.key)),
    ready: unheld.filter(issue => ready.has(issue.number)).map(issue => ({ issue, plan: ready.get(issue.number) })),
    close: unheld.filter(issue => !ready.has(issue.number)),
  };
}

export function move(env) {
  const repo = env.REPO;
  const now = Date.now();
  const issues = flakyIssues(repo);
  const open = issues.filter(issue => issue.state === 'open' && !isHeld(issue.labels ?? []));
  const comments = new Map(open.map(issue => [issue.number, ghLines(['api', '-X', 'GET', `repos/${repo}/issues/${issue.number}/comments`, '-f', 'per_page=100', '--paginate', '--jq', '.[] | {id, created_at, body}'])]));
  const moved = open.flatMap(issue => issueRecordings(issue, comments.get(issue.number), now));
  const plan = movePlan({ issues, ledger: readLedger(repo, { now }), moved, now });
  // The ledger is written first: an issue closes only once its recordings are safe.
  const ledger = writeLedger(repo, plan.write);
  for (const { issue, plan: due } of plan.ready) {
    gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${issue.number}`, ...readyLabels(issue.labels ?? []).flatMap(name => ['-f', `labels[]=${name}`]), '--jq', '.number']);
    gh(['api', `repos/${repo}/issues/${issue.number}/comments`, '-f', `body=${planComment(due, { ledger })}`, '--jq', '.html_url']);
    console.log(`#${issue.number}: due, ${due.recordings.length} recordings within ${DUE_DAYS} days, so it is ready-for-agent.`);
  }
  for (const issue of plan.close) {
    const mine = moved.filter(entry => entry.from === issue.number);
    if (!comments.get(issue.number).some(comment => String(comment.body).includes(COMMENT_MARK))) {
      gh(['api', `repos/${repo}/issues/${issue.number}/comments`, '-f', `body=${movedComment({ count: mine.length, ledger })}`, '--jq', '.html_url']);
    }
    const body = `${String(issue.body ?? '').replace(/\s+$/, '')}\n\n${movedMarker(Date.now())}\n`;
    gh(['api', '--method', 'PATCH', `repos/${repo}/issues/${issue.number}`, '-f', `body=${body}`, '-f', 'state=closed', '-f', 'state_reason=not_planned', '--jq', '.number']);
    console.log(`#${issue.number}: ${mine.length} recording${mine.length === 1 ? '' : 's'} moved to #${ledger}; closed as not planned.`);
  }
  console.log(`Moved ${plan.close.length} open flaky issue${plan.close.length === 1 ? '' : 's'} to the ledger (#${ledger}), readied ${plan.ready.length}, and left ${issues.filter(issue => issue.state === 'open').length - open.length} that someone holds.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) move(process.env);
