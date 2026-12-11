// A spec closes by itself when its last ticket closes, and reopens when one of its tickets reopens (#2548). Run by
// `.github/workflows/spec-auto-close.yml` on `issues: [closed, reopened]`, with `gh` and a GITHUB_TOKEN of `issues: write`.
// GitHub has no setting that closes a parent issue when its sub-issues close (GitHub's own `gh-aw` repository does it
// with an Actions workflow, `auto-close-parent-issues.yml`).
//
// `decide` is the whole decision and is pure: the parent's state and `sub_issues_summary` in, close, reopen or nothing out.
// `run` climbs the tree: a close or a reopen made with GITHUB_TOKEN starts no new workflow, so the run itself goes on to
// the parent's parent (a map above a spec) until `decide` says nothing.
// Reads, per level: one read of the issue's parent (`GET /issues/{n}/parent`, which also says whether there is one) and,
// only when the parent is open and a close is possible, one read of the parent for its summary. GitHub counts a close
// into the parent's `sub_issues_summary` about 3 seconds late (measured on throwaway issues, 2026-12-11), so the run waits
// `settleMs` before that read; a wait costs no read. Nothing else is read: the bots share one hourly limit.
// A failed read or write writes a warning and ends the climb without failing the job: the next close of a sibling
// tries again.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function decide({ event, parent }) {
  if (!parent) return 'nothing';
  if (event === 'reopened') return parent.state === 'closed' ? 'reopen' : 'nothing';
  if (event !== 'closed' || parent.state !== 'open') return 'nothing';
  const summary = parent.sub_issues_summary;
  if (!summary || !(summary.total > 0)) return 'nothing';
  return summary.completed === summary.total ? 'close' : 'nothing';
}

const maxLevels = 6; // a ticket, a spec, a map and a little over: a loop of parents cannot run for ever

const comments = {
  close: (parent, ticket) => `Every ticket under this spec is closed (${parent.sub_issues_summary.completed} of ${parent.sub_issues_summary.total}), the last being #${ticket}, so it closes by itself (#2548). It reopens if one of its tickets reopens.`,
  reopen: (_parent, ticket) => `#${ticket} was reopened, so this is open again: its work is not done (#2548). It closes by itself again when every ticket under it is closed.`,
};

export async function run({ event, ticket, repository, gh, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), settleMs = 10000 }) {
  let current = ticket;
  for (let level = 0; level < maxLevels; level++) {
    let parent;
    try {
      parent = JSON.parse(gh(['api', `repos/${repository}/issues/${current}/parent`]));
    } catch (error) {
      // A 404 says the issue has no parent: nothing to do. Any other failure is a read that failed.
      if (!/No parent issue found|HTTP 404/.test(`${error.stderr ?? ''}${error.message}`)) console.log(`::warning::could not read the parent of #${current}: ${String(error.stderr || error.message).trim()}`);
      return;
    }
    if (event === 'closed') {
      if (parent.state !== 'open') return; // already closed: no second read
      // The summary must count the close that started this level.
      await wait(settleMs);
      try {
        parent = JSON.parse(gh(['api', `repos/${repository}/issues/${parent.number}`]));
      } catch (error) {
        console.log(`::warning::could not read #${parent.number}: ${String(error.stderr || error.message).trim()}`);
        return;
      }
    }
    const verdict = decide({ event, parent });
    if (verdict === 'nothing') return;
    const state = verdict === 'close' ? 'closed' : 'open';
    try {
      gh(['api', '--method', 'POST', `repos/${repository}/issues/${parent.number}/comments`, '-f', `body=${comments[verdict](parent, current)}`]);
    } catch (error) {
      console.log(`::warning::could not comment on #${parent.number}: ${String(error.stderr || error.message).trim()}`);
    }
    try {
      const fields = verdict === 'close' ? ['-f', 'state=closed', '-f', 'state_reason=completed'] : ['-f', 'state=open', '-f', 'state_reason=reopened'];
      gh(['api', '--method', 'PATCH', `repos/${repository}/issues/${parent.number}`, ...fields]);
    } catch (error) {
      console.log(`::warning::could not ${verdict} #${parent.number}: ${String(error.stderr || error.message).trim()}`);
      return;
    }
    console.log(`#${parent.number} ${state === 'closed' ? 'closed' : 'reopened'} (${verdict}) because #${current} ${event}`);
    current = parent.number;
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const gh = args => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  await run({ event: payload.action, ticket: payload.issue.number, repository: process.env.GITHUB_REPOSITORY, gh });
}
