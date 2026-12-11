// A spec closes by itself when its last ticket closes, and reopens when one of its tickets reopens (#2548). Run by
// `.github/workflows/spec-auto-close.yml` on `issues: [closed, reopened]`, with `gh` and a GITHUB_TOKEN of `issues: write`.
// GitHub has no setting that closes a parent issue when its sub-issues close (GitHub's own `gh-aw` repository does it
// with an Actions workflow, `auto-close-parent-issues.yml`).
//
// `decide` is the whole decision and is pure: the parent's state and `sub_issues_summary` in, close, reopen or nothing out.
// `run` climbs the tree: a close or a reopen made with GITHUB_TOKEN starts no new workflow, so the run itself goes on to
// the parent's parent (a map above a spec) until `decide` says nothing. A parent already in the state the event asks for
// (closed under a close, open under a reopen) is passed through, not stopped at: a climb that failed at the map is then
// finished by the next sibling's event instead of stopping for ever at the spec it had already changed.
// A parent is written only when its `repository_url` is this repository's: the number alone names no issue (#2606).
// Reads, per level: one read of the issue's parent (`GET /issues/{n}/parent`, which also says whether there is one) and,
// only when the parent is open and a close is possible, one read of the parent for its summary. GitHub counts a close
// into the parent's `sub_issues_summary` about 3 seconds late (measured on throwaway issues, 2026-12-11), so the run waits
// `settleMs` before that read; a wait costs no read. Nothing else is read: the bots share one hourly limit.
// A failed read or write writes a warning and ends the climb without failing the job: the next close of a sibling
// tries again. Every call to `gh` is written to the log, so a run shows its own reads.
// shortcut: two siblings closing within the same few seconds can both find the parent complete, and the parent gets two
// comments (a second close of a closed issue changes nothing); a summary that lags past the wait leaves the spec open
// until another close or a hand close; and a close and a reopen racing on one spec can leave it closed over open work,
// because telling them apart needs reads the run may not make. Upgrade when one is seen.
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

const warn = (what, error) => console.log(`::warning::could not ${what}: ${String(error.stderr || error.message).trim()}`);

export async function run({ event, ticket, repository, gh: rawGh, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), settleMs = 10000 }) {
  const gh = args => {
    console.log(`gh ${args.join(' ')}`);
    return rawGh(args);
  };
  let current = ticket;
  for (let level = 0; level < maxLevels; level++) {
    let parent;
    try {
      parent = JSON.parse(gh(['api', `repos/${repository}/issues/${current}/parent`]));
    } catch (error) {
      // gh says "No parent issue found" when there is none: nothing to do. Any other failure is a read that failed.
      if (!/No parent issue found/.test(`${error.stderr ?? ''}${error.message}`)) warn(`read the parent of #${current}`, error);
      return;
    }
    if (!String(parent.repository_url).toLowerCase().endsWith(`/repos/${repository}`.toLowerCase())) {
      console.log(`::warning::the parent of #${current} is #${parent.number} of ${parent.repository_url}, not of ${repository}: left alone`);
      return;
    }
    if (event === 'closed') {
      if (parent.state !== 'open') {
        current = parent.number; // already closed: no second read, and its own parent may still be open
        continue;
      }
      // The summary must count the close that started this level.
      await wait(settleMs);
      try {
        parent = JSON.parse(gh(['api', `repos/${repository}/issues/${parent.number}`]));
      } catch (error) {
        warn(`read #${parent.number}`, error);
        return;
      }
    }
    const verdict = decide({ event, parent });
    if (verdict === 'nothing') {
      if (event === 'reopened' && parent.state === 'open') { current = parent.number; continue; } // open already: look above it
      return;
    }
    try {
      const fields = verdict === 'close' ? ['-f', 'state=closed', '-f', 'state_reason=completed'] : ['-f', 'state=open', '-f', 'state_reason=reopened'];
      gh(['api', '--method', 'PATCH', `repos/${repository}/issues/${parent.number}`, ...fields]);
    } catch (error) {
      warn(`${verdict} #${parent.number}`, error);
      return;
    }
    // The comment follows the write, so a parent that did not change never says it did.
    try {
      gh(['api', '--method', 'POST', `repos/${repository}/issues/${parent.number}/comments`, '-f', `body=${comments[verdict](parent, current)}`]);
    } catch (error) {
      warn(`comment on #${parent.number}`, error);
    }
    console.log(`#${parent.number} ${verdict === 'close' ? 'closed' : 'reopened'} because #${current} ${event}`);
    current = parent.number;
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const gh = args => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  await run({ event: payload.action, ticket: payload.issue.number, repository: process.env.GITHUB_REPOSITORY, gh });
}
