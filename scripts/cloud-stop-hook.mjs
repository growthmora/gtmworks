#!/usr/bin/env node
// The Stop hook of a Claude Code cloud session (#2568). `.claude/settings.json` runs it each time the session is about to
// end its turn. The cloud harness tells a session not to open a pull request unless asked, or to open a draft, which beats
// AGENTS.md's "opens one pull request": sessions ended with pushed work and no ready pull request, and the dispatcher's
// nudge came 26 to 49 minutes later. On a branch other than `main` whose commits are not all on `origin/main`, the hook
// blocks the stop, once, while the branch has no open pull request, only a draft, or a ready one with neither auto-merge
// armed nor a merge-queue entry (a squash-merged branch whose head is the merged pull request's passes). "Once" is once
// for each state of the branch (#5098): the states it blocked (head commit, pull requests, `check` result) are lines of
// `cloud-stop-hook` in the clone's git folder, and a later stop in one of them passes, so a session waiting on CI is
// not called again at the end of every turn. It never traps a session: outside a cloud session, with `stop_hook_active`
// true (the stop it already blocked), or whenever git or `gh` cannot say whether the work is handed off, it lets the
// stop through.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const REASON = [
  'Your branch has commits that are not on origin/main, and its pull request is not ready for the merge queue.',
  'Open or finish it as AGENTS.md and docs/agents/pull-requests.md say: the body says `Closes #<n>` and ticks every',
  "acceptance line of the ticket with where it was proved; the pull request is ready for review (not a draft); and",
  'auto-merge is armed (`gh pr merge <n> --auto --squash`; in a cloud session, REST or the GitHub MCP tools).',
  "If it truly waits, say why in your reply and name the running proof or check it is still waiting on.",
].join(' ');

// One time budget for every call, inside the 60 seconds `.claude/settings.json` gives the hook; a call past it throws.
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

// The newest merge-queue event on the pull request's timeline (oldest first, 100 a page), or null: it says whether the
// pull request is waiting in the queue. The timeline is read to its last page, however long (#2577): a partial read is
// never taken for the whole one, and a read the time budget cannot finish throws, so the stop passes.
function lastQueueEvent(number) {
  let last = null;
  for (let page = 1; ; page++) {
    const events = ghList(`repos/{owner}/{repo}/issues/${number}/timeline?per_page=100&page=${page}`);
    for (const event of events) if (event.event === 'added_to_merge_queue' || event.event === 'removed_from_merge_queue') last = event;
    if (events.length < 100) break;
  }
  return last;
}

// Null when the branch's work is where AGENTS.md wants it: merged, or a ready pull request that auto-merge or the queue
// holds. Otherwise the state of its pull requests (an empty list when it has none), as a line of the record says it; the queue event's id tells a second
// removal from the first.
function unfinishedPulls({ branch, head }) {
  const pulls = ghList(`repos/{owner}/{repo}/pulls?head={owner}:${encodeURIComponent(branch)}&state=all&per_page=30`);
  const states = [];
  for (const pull of pulls) {
    let queue = null;
    if (pull.state === 'open' && !pull.draft) {
      if (pull.auto_merge) return null;
      queue = lastQueueEvent(pull.number);
      if (queue?.event === 'added_to_merge_queue') return null;
    } else if (pull.merged_at && pull.head?.sha === head) return null;
    states.push([pull.number, pull.state, Boolean(pull.draft), Boolean(pull.auto_merge), queue && `${queue.event} ${queue.id}`]);
  }
  return states;
}

// The result of the head's newest `check` run; `waiting` while it has none, or when it cannot be read
// (GitHub does not know a head that is not pushed yet): the block does not depend on it, so a failed read is never a pass.
function checkResult(head) {
  try {
    const { check_runs: runs } = JSON.parse(run('gh', ['api', `repos/{owner}/{repo}/commits/${head}/check-runs?check_name=check&per_page=100`]));
    return runs.reduce((newest, one) => (newest && newest.id > one.id ? newest : one), null)?.conclusion ?? 'waiting';
  } catch { return 'waiting'; }
}

// True when an earlier stop was blocked in this state; else records it as blocked now. A record that cannot be read or written is no
// record, so the stop is blocked.
function blockedBefore(state) {
  try {
    const record = join(run('git', ['rev-parse', '--absolute-git-dir']).trim(), 'cloud-stop-hook');
    let blocked = '';
    try { blocked = readFileSync(record, 'utf8'); } catch { /* none yet, or unreadable */ }
    if (blocked.split('\n').includes(state)) return true;
    appendFileSync(record, `${state}\n`);
  } catch { /* not recorded */ }
  return false;
}

function main() {
  if (process.env.CLAUDE_CODE_REMOTE !== 'true') return;
  let input = {};
  try { input = JSON.parse(readFileSync(0, 'utf8')); } catch { /* no input: the stop is not one the hook blocked */ }
  if (input.stop_hook_active === true) return;
  let work, pulls;
  try {
    work = branchState();
    pulls = work && unfinishedPulls(work);
  } catch { return; }
  if (!pulls || blockedBefore(JSON.stringify([work.branch, work.head, pulls, checkResult(work.head)]))) return;
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: REASON })}\n`);
}

main();
