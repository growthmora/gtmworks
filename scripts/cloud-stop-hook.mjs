#!/usr/bin/env node
// The Stop hook of a Claude Code cloud session (#2568). `.claude/settings.json` runs it each time the session is about to
// end its turn. The cloud harness tells a session not to open a pull request unless asked, or to open a draft, which beats
// AGENTS.md's "opens one pull request": sessions ended with pushed work and no ready pull request, and the dispatcher's
// nudge came 26 to 49 minutes later. On a branch other than `main` whose commits are not all on `origin/main`, the hook
// blocks the stop, once, while the branch has no open pull request, only a draft, or a ready one with neither auto-merge
// armed nor a merge-queue entry (a squash-merged branch whose head is the merged pull request's passes). It never traps a
// session: outside a cloud session, with `stop_hook_active` true (the stop it already blocked), or whenever git or `gh`
// cannot say, it lets the stop through.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const REASON = [
  'Your branch has commits that are not on origin/main, and its pull request is not ready for the merge queue.',
  'Open or finish it as AGENTS.md and docs/agents/pull-requests.md say: the body says `Closes #<n>` and ticks every',
  "acceptance line of the ticket with where it was proved; the pull request is ready for review (not a draft); and",
  'auto-merge is armed (`gh pr merge <n> --auto --squash`; in a cloud session, REST or the GitHub MCP tools).',
  "If it truly waits, say why in your reply and name the running proof or check it is still waiting on.",
].join(' ');

// One time budget for every call, inside the 60 seconds `.claude/settings.json` gives the hook; a call past it throws, and the stop passes.
// CLOUD_STOP_HOOK_BUDGET_MS shortens it for tests/cloud-stop-hook.test.mjs only (#2577).
const deadline = Date.now() + (Number(process.env.CLOUD_STOP_HOOK_BUDGET_MS) || 45000);
const run = (command, args) => {
  const timeout = Math.min(15000, deadline - Date.now());
  if (timeout <= 0) throw new Error('out of time');
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout });
};
// A list GitHub answers; anything but a JSON list is a state the hook cannot read, so it throws and the stop passes (#2577).
const ghList = (endpoint) => {
  const answer = JSON.parse(run('gh', ['api', endpoint]));
  if (!Array.isArray(answer)) throw new Error(`${endpoint} answered no list`);
  return answer;
};

// The commits of this branch that origin/main lacks, and the branch's name; null when git cannot say.
function branchState() {
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  if (branch === 'HEAD' || branch === 'main') return null;
  const ahead = Number(run('git', ['rev-list', '--count', 'origin/main..HEAD']).trim());
  if (!(ahead > 0)) return null;
  return { branch, head: run('git', ['rev-parse', 'HEAD']).trim() };
}

// Is the pull request waiting in the merge queue? The newest queue event on its timeline says (oldest first, 100 a page).
// The timeline is read to its last page, however long (#2577): a partial read is never taken for the whole one, and a read
// the time budget cannot finish throws, so the stop passes.
function inMergeQueue(number) {
  let last = null;
  for (let page = 1; ; page++) {
    const events = ghList(`repos/{owner}/{repo}/issues/${number}/timeline?per_page=100&page=${page}`);
    for (const event of events) if (event.event === 'added_to_merge_queue' || event.event === 'removed_from_merge_queue') last = event.event;
    if (events.length < 100) break;
  }
  return last === 'added_to_merge_queue';
}

// True when the branch's work is where AGENTS.md wants it: merged, or a ready pull request that auto-merge or the queue holds.
function workIsHandedOff({ branch, head }) {
  const pulls = ghList(`repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(branch)}&state=all&per_page=30`);
  for (const pull of pulls) {
    if (pull.state === 'open') {
      if (pull.draft) continue;
      if (pull.auto_merge || inMergeQueue(pull.number)) return true;
    } else if (pull.merged_at && pull.head?.sha === head) return true;
  }
  return false;
}

function main() {
  if (process.env.CLAUDE_CODE_REMOTE !== 'true') return;
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { /* no input: the stop is not one the hook blocked */ }
  if (input.stop_hook_active === true) return;
  let state;
  try {
    state = branchState();
    if (!state || workIsHandedOff(state)) return;
  } catch { return; }
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: REASON })}\n`);
}

main();
