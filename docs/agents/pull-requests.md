# Pull requests

Rules that apply to some pull requests only. `AGENTS.md` points here by case.

## A change a person can see

Add its entry as a file of its own in the same pull request, `lib/whats-new/<issue>.json`: its issue, the merge date,
and a title with one sentence, in English (ADR 0070; `lib/whats-new/README.md` shows one). Two pull requests
never write the same file to add their entries, so neither puts the other in conflict (#1231). Never add to
`lib/whats-new.json`: it is closed at #1231's own entry, the one an install from before #1231 reads to find the build
that reads the folder. The install owner reads the entry in Update ready and
What's new (#442, #917).

## Pictures in a pull request

A pull request's pictures are shown in its body and never reach `main` (#5601): `.gitignore` names `design/compare/`,
where the specs and the `Design compare` captures go, and `tests/public-tree.test.mjs` fails a tracked file there. To
show pictures:

1. Commit them alone: `git add -f design/compare/<issue>/`, then `git commit`. Note the commit's full SHA.
2. Take them out in the next commit: `git rm -r --cached design/compare/<issue>/`, then `git commit`.
3. Push both commits together, so no head of the pull request holds a picture.
4. Show each in the body by the first commit's address:
   `https://raw.githubusercontent.com/<owner>/<repository>/<commit>/design/compare/<issue>/<name>.png`.

GitHub keeps a pull request's commits after the squash merge, so the pictures go on showing.

## A flaky-test row

A pull request that adds or changes a flaky-test row writes only that row's file, `docs/testing/flaky/<issue>.md`,
named after the row's first issue and keeping `docs/testing.md`'s columns, as the What's new rule above says for its
entries (#2095, #1231). Two pull requests that add different rows never write one file, so neither puts the other in
conflict. `node scripts/testing-flaky.mjs --print` prints the files as one table.

## A change that builds a line of `ROADMAP.md`

The pull request does not edit `ROADMAP.md` or the README's Roadmap list (#1821): every feature's mark in that one file
put the other open pull requests in conflict, and each merge of `main` to clear it cost a full CI run. Its body carries
a `## Roadmap` heading with one bullet per line it touches, in this exact form:

```markdown
## Roadmap

- <area heading> | <the line's current text, quoted exactly as in ROADMAP.md, or NEW> | <the new text, with its marker and evidence brackets>
```

Quote the current text exactly, so the pass finds the line even when other pull requests have moved it. The new text
marks merged work 🟡, never ✅: ✅ is "merged and released", which Hermes's pass sets once the release that carries the
merge is out, and only on a line whose whole feature is then built. A line the pull request builds in part says in its
new text what is left, and stays 🟡 after the release until a later pull request builds the rest. A feature found on the way is a `NEW` bullet marked ⚪. The pull request's number and its `Closes #n` stay
in its body; the pass adds `#<pr>` to the line's brackets. A body with no `## Roadmap` heading changes no line.

Hermes's docs-only pull request applies the blocks after the merge, several merged pull requests at once, in
`ROADMAP.md` and the README's Roadmap list.

## An acceptance line this session cannot prove

A line of a ticket's acceptance list that needs a machine, a credential or a measurement the session lacks (a disk
bigger than the cloud session's, a fact from production) is moved out of the pull request at once, as soon as the
session sees it cannot prove it, not after runs that try. The session posts one `ASK-HERMES:` comment on that
ticket, naming the line and why it cannot be proved here, with this default:
"I open the pull request now with `Refs #<n>` for this ticket, and the line stays on the ticket".
When nobody has answered by the time the other lines are ticked, it opens the pull request on that default. The pull
request is not held for the line: its body says `Refs` instead of `Closes` for that ticket and does not copy the line
as a box (`check`, `scripts/pr-body-ticked.mjs`, fails any unticked box in the body), and the ticket stays open with
the line. The rule of `AGENTS.md` that every acceptance line is ticked holds for each ticket the body closes.
Why: #3693's `check` failed seven times on one unticked line of #3681 (the whole-run disk floor) that two sessions'
complete runs on the cloud disk could not prove, and its two proved tickets waited about 3.5 h more for the line to
leave (#3725).

Done when the pull request body has no unticked line of a `Closes` ticket except one answered on the ticket.

## No CI run on the head

GitHub creates no `pull_request` run while a pull request conflicts with its base, so a missing run is read as a
conflict first, the same conflict the merge queue table below starts with (#3625).

| Case | How it reads | What the session does |
| --- | --- | --- |
| No CI run on the head | `gh api repos/growthmora/gtmworks/pulls/<n> --jq .mergeable_state` prints `dirty` | merge `main` into the branch, resolve the conflict, run the checks and push; the run starts on that push. When the state is anything but `dirty` (`blocked` is what a missing required `check` reads), it is no conflict: a manual dispatch (`gh workflow run ci.yml --ref <branch>`) is then the fallback only to see why the workflow does not start, as a `workflow_dispatch` run does not count for the required `check`, and the `pull_request` run comes from the branch's next push (merging `main` into it). When that merge says `Already up to date`, there is nothing to push (never an empty commit, and a title or body edit runs `check` alone, no suite): write it as an `ASK-HERMES:` comment on the issue with the pull request's number and head SHA. Done when the head shows a `pull_request` run of CI (`gh api "repos/growthmora/gtmworks/actions/workflows/ci.yml/runs?event=pull_request&head_sha=<sha>" --jq '.workflow_runs[].pull_requests[].number'` prints the pull request's number) |

## GitHub refuses to arm auto-merge

GitHub refuses when the pull request is already in clean status (every requirement met). Read `mergeStateStatus`
`CLEAN` (or `mergeable_state` `clean` over REST) yourself, then merge it: squash, never `--admin`. `gh` does not enforce
the check: `gh pr merge <n> --squash`. In a cloud session, where `gh` cannot reach GraphQL, use the GitHub MCP merge
tool with the head SHA pinned. A green pull request left waiting stalls everything behind it. The merge queue is
required (#1219): a clean pull request is added to the queue instead of merged; never merge around it.

## A pull request leaves the merge queue

The `main` ruleset requires the merge queue (#1219, `docs/testing.md`). An armed pull request enters it by itself when
its requirements are met. GitHub posts no comment and no review when it leaves: the timeline gets
`removed_from_merge_queue` and auto-merge is turned off. A subscribed session gets a `pull_request.dequeued` notice
(reason `CI_FAILURE` for a red group), but in the drill it arrived 25 minutes late (`docs/merge-queue-drill.md`,
#1342). So while a pull request is queued, read its timeline until it is `merged` or removed: `gh api "repos/growthmora/gtmworks/issues/<n>/timeline?per_page=100&page=<N>"`, the last page (the timeline
is oldest first).

Once removed, tell which way it left, in the order of the table: a conflict first, as a conflict can leave the group's
run cancelled or missing too. Its group's run is the `merge_group` run whose branch is
`gh-readonly-queue/main/pr-<n>-…` (`gh api "repos/growthmora/gtmworks/actions/runs?event=merge_group&per_page=20"`).

| Way out | How it reads | What the session does |
| --- | --- | --- |
| A merge conflict | the pull request's `mergeable_state` is `dirty` (`gh api repos/growthmora/gtmworks/pulls/<n>`): a change that merged ahead of it touched the same lines | merge `main` into the branch, resolve the conflict, run the checks, push, and arm auto-merge again |
| A red group | the group's run ended `failure` | read the failed run and follow the cases below |
| A timeout | the group's `check` did not finish within 110 minutes, the queue's status check timeout (`docs/testing.md`): the run is still going or was cancelled, with no failed job | arm auto-merge again, which queues it again. If it times out a second time, write it on its issue with both runs |
| A person removed it | `removed_from_merge_queue` with a person as its actor, and the group's run did not fail | leave it as it is and write it on its issue |

A push to a queued branch does not remove it: GitHub refuses the push (`GH006: … Branches that are queued for merging
cannot be updated`, seen on #1410). A change found while it is queued, such as a late review, waits for the merge and
goes in a new pull request (below). A defect that must not reach `main` needs the pull request taken out of the queue
first, and a cloud session cannot do that (dequeuing is GraphQL only): write it as one short comment on the issue for
Omar, then push the fix and arm auto-merge again once it is out.

A red group is read by where its run failed:

- A failure in what the pull request changed, or in a test whose code under it the pull request changed, is fixed on
  its branch: push, and arm auto-merge again.
- A failure in how it meets a pull request ahead of it in the queue (two migrations that change one function, seen in
  the schema snapshot; two rows for one test case in `tests/rows/`, the drill): its own run stays green, because it
  never saw the other change. Two migrations no longer meet on one version: each takes its version from its own ticket
  (`scripts/migration-version.mjs`, ADR 0047), and keeps it. Wait for that pull request to leave the queue:
  - It merged: merge `main` into the branch so its own run fails the same way, fix it there, push, and arm auto-merge
    again.
  - It left without merging: the collision is not on `main`, so arm auto-merge again with the branch as it is. Its new
    group may hold other pull requests ahead of it: if it fails again, read that group's run the same way, as a new
    collision may be there. The pull request that left meets the collision when it comes back, and fixes it there.
- A failure in a test the pull request did not edit, and whose code it did not change, that the collision case above
  does not explain (no pull request ahead of it in the group touched that test or its code), is unstable only when that
  test is also red on `main` at that time (the latest push runs:
  `gh api "repos/growthmora/gtmworks/actions/runs?branch=main&event=push&per_page=10"`) or passes on its retry.
  - Red on `main` too: it is unstable. Open a `flaky` issue for the test unless one is open (`docs/testing.md`,
    Setting a test aside), and arm auto-merge again once that test is green on `main` (set aside or fixed), not before:
    queued over a red `main`, it fails again.
  - Green on `main`: arm auto-merge again, which queues it again; that is the retry. Green on the retry: it is unstable,
    and gets its `flaky` issue the same way.
  - Red again on the retry and green on `main`: the failure is the pull request's own. Find what it changed under the
    test and fix it on its branch.

## Review findings: one push per round

A review (CodeRabbit, `code-review`, Codex or Claude) comes as a round of findings. Read every finding of the round,
fix the real ones together, answer each in its thread, run your checks once and push once (#1702). Each push starts a
full CI run and can start a new review round, so a finding fixed and pushed on its own costs a run and a review: #1587
took 39 commits for 25 threads. A finding that arrives while you are still fixing the round joins it.

## A review that lands after a pull request is queued

The queue checks review threads when the pull request enters it and, as seen on #1345, not again: #1345 entered at
19:44:57Z, CodeRabbit's review opened a thread at 19:45:59Z, and the queue merged it at 19:51:13Z with the thread open
(#1346). Omar's rule of 2026-11-15 (`AGENTS.md`, Merge) stands: a session arms auto-merge once its pull request is
ready and does not wait for CodeRabbit to post. A thread opened after the pull request was queued or merged is still
answered in its thread by the session that built the pull request. A pull request gets at most one direct follow-up
pull request for the findings that landed after it was queued (Omar, 2026-12-11, decision 0174): that follow-up waits
for CodeRabbit's review to post, with every thread answered, before auto-merge is armed; it is the one pull request that
does wait. A follow-up that changes only files `.coderabbit.yaml` excludes gets no review; its check reporting no files
to review ends the wait. No pull request is stacked on its branch. Why: each follow-up was queued before its own
review and drew new findings, so one ticket (#2747) opened seven stacked pull requests in about 90 minutes. A finding
that is real is filed in its area's findings ticket with `node scripts/finding.mjs file --area <area:label> --title
<one line> --source <the thread's link> --body-file <file> --category bug|enhancement`, its body holding **What is
wrong**, **The fix**, **Proved by** and **Home** (#3130, decision 0194, `docs/agents/issue-tracker.md`; a wish or a
call only Omar can make is `--category wish` or `--needs-omar`, with **What is wrong** and **Why**, and waits for
triage), even when the original issue is closed: leave a reference to it on that issue, answer the review thread with
the ticket's link, and resolve the thread (a fault about code only the queued pull request has is refused until it
merges, #3775: it is filed once the merge lands, and the thread waits for that link); a session builds the ticket in a new pull request. A finding the session
fixes in its own pull request is not filed. If Omar decides that reviews must finish before a pull request is armed,
this rule and the merge line of `AGENTS.md` change with it.
