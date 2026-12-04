# The merge queue, proven on `main` (#1342)

Run by a cloud build session on 2026-12-03, 18:40Z to 19:10Z, the first half hour after the `main` ruleset
(`main: CI required (native path)`, updated 18:34:18Z) began to require the merge queue. Every time below is read from
the pull requests' timelines (`added_to_merge_queue`, `merged`, `removed_from_merge_queue`) and from the runs, over
`gh api` REST. The ruleset as read at 18:41Z: merge method `SQUASH`, grouping `ALLGREEN`, 2 groups built at once,
groups of 1 to 5 with no wait (0 minutes), checks awaited 110 minutes, required check `check`, branches not required to
be up to date (`strict_required_status_checks_policy: false`). These are the values `docs/testing.md` gives.

## Verdict

**The queue does what `docs/testing.md` says.** A pull request with auto-merge armed entered the queue by itself and
merged after its group ran every suite; two pull requests that each passed alone did not both reach `main`: the second
was removed by the queue when its group's `check` failed on the combined tree, and `main` kept its required `check`
green. Two things go further than the document said, and are now in it:

1. **A group's run decides its suites over its own entry only.** A group's `merge_group` event names as its base the
   head of the group ahead of it, not `main`. So a group stacked on another group's pull request runs the long suites
   only when its own change needs them; `fast` (the static checks, the node tests and the component tests) always runs,
   on the whole combined tree, which is where both collisions of this kind (#1071 and the drill) are caught.
2. **Two groups that pass together move `main` in one push** (#1324, seen): #1340 and #1343 merged in the same second,
   and `main` went from `5f1ea10` to `9f63630` with one push run. #1340's own commit `274be04` has a group run and no
   push run, so no release can be proven for it; the next commit can.

## 1. A real pull request through the queue: #1340

#1340 (*An answered question stays in the Conversation with the answer that was given*) had auto-merge armed before
the queue was turned on and was the first to become green after it. Nobody queued it by hand: GitHub added it
(`added_to_merge_queue` 18:40:09Z, actor the account that armed auto-merge).

| What | Read |
| --- | --- |
| Its group | `gh-readonly-queue/main/pr-1340-5f1ea10…`: #1340 alone on `main` at `5f1ea10` |
| The group's run | [CI 47176450818](https://github.com/growthmora/gtmworks/actions/runs/47176450818), `merge_group`, 18:40:28Z to 19:05:57Z |
| Its suites | `changes` answered `components`, `database`, `integration` and `install` all true; 37 of its 39 jobs passed (`flaky-record` among them, with no retried test to record); the other two, `budgets` and `install-measure`, run on a push to `main` only and were skipped |
| `check` | success, 19:05:56Z |
| Merged | 19:06:21Z, squashed as `274be04`; the queue removed the entry with the merge (`removed_from_merge_queue`, `github-merge-queue[bot]`) and the branch was deleted |
| Time in the queue | 26 min 12 s |

`main` moved to `9f63630` (this commit and #1343's, below, in one push). The push run for it is
[CI 47181281630](https://github.com/growthmora/gtmworks/actions/runs/47181281630); the release's provenance for
`9f63630`, a commit that came through the queue, is under **Provenance** below.

## 2. The drill: two pull requests that collide

### The pair, and why it stands for two migrations with one version

`tests/testing-doc.test.mjs` holds every case row of a browser spec unique by its title (*every case of the functional
project has its decision*: `"<title>" has more than one row`). #1343 added one `removed` case row to
`tests/rows/frame.spec.ts.md`, at the top of its cases; #1344 added the same row at the end of the same file. Git merges
the two with no conflict, each passes alone, and the combined tree keeps the row twice. Two migrations with one version
(#1071) are the same shape: two different files, each valid alone, merged with no conflict, and one check
(`tests/migration-statements.test.mjs`, *every migration has a version of its own*) that is red only on the combined
tree. Both checks are node tests of the `fast` job, which every group runs.

The row is harmless: `tests/rows/` is read by the tests and `node scripts/testing-doc.mjs --print` only, no install
reads it, and a `removed` row for a case that never existed changes no test. No migration was added.

Proved before opening, on local branches: each alone passed `tests/testing-doc.test.mjs` (7 of 7), the merge of both
was clean and failed it with the one message above.

### What happened

| Time (Z) | Event |
| --- | --- |
| 18:43 | [#1343](https://github.com/growthmora/gtmworks/pull/1343) and [#1344](https://github.com/growthmora/gtmworks/pull/1344) opened, auto-merge armed on both (18:44:00, 18:44:02) |
| 18:48:58 | #1343 green alone ([CI 47177056291](https://github.com/growthmora/gtmworks/actions/runs/47177056291)) and added to the queue by itself, behind #1340 |
| 18:49:17 | #1343's group run starts ([CI 47178097387](https://github.com/growthmora/gtmworks/actions/runs/47178097387), base `274be04`, the head of #1340's group) |
| 18:56:09 | #1344 green alone ([CI 47177063662](https://github.com/growthmora/gtmworks/actions/runs/47177063662)) and added to the queue by itself, third |
| 19:01:58 | #1343's group green (`fast` only: its own change is one row file) |
| 19:02:25 | #1344's group run starts ([CI 47180560014](https://github.com/growthmora/gtmworks/actions/runs/47180560014)); it waited 6 min 16 s for one of the 2 building slots |
| 19:06:21 | #1340 and #1343 merged together; `main` at `9f63630` |
| 19:08:02 | #1344's group `check` red: `fast` failed on `frame.spec.ts: "drill #1342: one case decided by two pull requests" has more than one row` |
| 19:08:24 | #1344 removed from the queue (`removed_from_merge_queue`, `github-merge-queue[bot]`); auto-merge off, the pull request open, unmerged, still `clean` by its own run |

Times in the queue: #1343, 17 min 23 s to its merge; #1344, 12 min 15 s to its removal.

`main` before: the push run of `5f1ea10`, [CI 47165088033](https://github.com/growthmora/gtmworks/actions/runs/47165088033),
had its required `check` green; the run as a whole is marked failed, by its `install-measure` job, which is no stage of
`check` (#408). `main` after: the push run of `9f63630`,
[CI 47181281630](https://github.com/growthmora/gtmworks/actions/runs/47181281630), 19:06:23Z to 19:26:33Z, every job
and `check` green.

What the removal looks like to the pull request's session: no comment and no review; a `removed_from_merge_queue`
event on the timeline, auto-merge disarmed, and a failed `merge_group` run whose branch names the pull request
(`gh-readonly-queue/main/pr-1344-…`). The session subscribed to #1344's activity did get a `pull_request.dequeued`
notice (reason `CI_FAILURE`, queued 19:08:27Z), but it reached the session about 25 minutes later, in one batch with
every other notice of the drill, after the session had read the removal from the timeline. The rule in
`docs/agents/pull-requests.md` therefore has a session read the timeline itself rather than wait for the notice.

### Cleanup

#1344 was closed unmerged. #1343's branch was deleted by the merge; #1344's branch
`claude/merge-queue-collision-0dzc8a-drill-b` could not be deleted from the cloud session (the proxy refuses a branch
deletion), so it is asked of Omar on #1342 (`ASK-HERMES:`). The row #1343 merged is removed by #1342's own pull request, which leaves
`tests/rows/frame.spec.ts.md` as it was at `5f1ea10`.

## Provenance

The release workflow followed both CI runs of `9f63630`. The one after its group's run,
[Release 47181604904](https://github.com/growthmora/gtmworks/actions/runs/47181604904) (19:08:08Z), skipped every job: a
`merge_group` run proves no release. The one after its push run,
[Release 47185041447](https://github.com/growthmora/gtmworks/actions/runs/47185041447) (19:26:37Z), passed `provenance`
at 19:26:49Z:

```
provenance: 9f63630ab86457908e363fc6fa66d2b028e95129 passed the required check in CI run 47181281630 on a push to main
```

`9f63630` is #1343's squash, the head of a group that came through the queue. #1340's `274be04`, merged in the same
push, has no push run and so no provenance of its own (#1324).
