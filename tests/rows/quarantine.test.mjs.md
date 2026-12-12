file: `quarantine.test.mjs`
promise: A test whose failure fails the merge queue's groups of 2 different pull requests inside 4 hours is quarantined from the queue until its fix merges (#2747): the groups' shard reports name the failed tests, a group's branch names its pull request, and a test is due when 2 or more pull requests' groups failed it, it is not listed and it has an open `flaky` issue (one with none, one failed group, two groups of one pull request and a failure older than 4 hours are not).
promise; the list, `tests/quarantine.json`, holds 10 entries at most, each a spec file and title, an issue and an ISO date, a test once; an entry older than 7 days is stale (#2747).
promise; the queue's browser run, and only it (`GTMWORKS_QUARANTINE=true`), leaves a listed test out by its file and exact title through Playwright's `grepInvert`, while the same config lists it for every other run; every committed entry names a test Playwright lists (#2747).
promise; `watch`, with a stand-in `gh` and a local remote, opens one pull request that adds the test, never closes its issue, asks for `check` on the branch and arms auto-merge; it opens nothing for one failed group or a test with no flaky issue, comments on the issue when the list is full, and leaves a test an open quarantine pull request already adds (#2747).
promise; `expire` reopens the issue of an entry older than 7 days at `priority:p0` and `ready-for-agent` with one comment and fails the run, and does not comment again on an issue that is so already (#2747).
promise; `check-pr` fails a pull request that closes a listed test's issue and keeps its entry, and one that removes an entry without closing its issue; the fix passes (#2747).
promise; the pattern is the file and then the whole title path: a listed title does not skip the same title under a describe; an entry moved to another issue after the old one is closed, and a sign-in or Company isolation test (by file name or by its case row), are refused; the watcher leaves such a test in the queue (#2760).
promise; an open quarantine pull request with no check run or no auto-merge is finished by the next watch, and a set-up one is left alone; `check-pr` reads the base a pull request's merge commit has as its first parent (#2760).
promise; the watcher also leaves a case in the queue when only its "stays" row names sign-in or Company isolation, and resumes or arms only a pull request from a `quarantine/` branch of this repository into `main` (#2763).
promise; the issue of a test it quarantines is set to `priority:p0` and `ready-for-agent` before anything is pushed, an open pull request stands in only for the test its body names (marked for the next run, so a backtick in a title cannot hide it), and one proposal is open at a time (#2767, #2774).
promise; two tests of one issue get two branches, and a branch left with no pull request by a failed step is written again by the next run (#2772).
promise; the pattern keeps a separator inside a title, and the open-pull-request lookup reads every page (#2774, #2777).
promise; an open proposal that lacks its check or auto-merge is finished even when nothing is due, and a new proposal is built from `main` as it is, not from the list read before another one merged (#2781).
promise; a test is also due when the flaky test ledger shows it passed on a retry within 14 days and it has no open issue: its closed issue is used, and `watch` opens one at `priority:p0` and `ready-for-agent` naming the ledger's recordings for a test that has none, its entry naming it; a closed issue, a recording older than 14 days and an open issue no run reached in 14 days show nothing (#2902).
promise; an open issue shows a retry only by a recorder comment within 14 days, never by a person's comment or another update, and a hold takes the one-time move's marker out of the issue it reopens (#2960).
promise; a recorder comment counts only when the workflows' bot made it, not edited it, within 14 days and it names this very test, so a person's copy of its words or a comment about another test of the issue shows nothing; a failed read of one issue's comments shows no retry of that test alone (#2978).
promise; after one test's failed comment read, the watch still quarantines the next due test and holds its issue (#2999).
promise; the run summary lists each skipped test with its issue; the workflows set the queue's variable on the browser shards and the chat's open time only on a `merge_group`, and hold only the permissions they need (#2747).
runtime: 10 s
also guarded by: `ci-verdict.test.mjs` for `check`
decision: new (#2747)
decision, extended (#2760)
decision, extended (#2763)
decision, extended (#2767)
decision, extended (#2772)
decision, extended (#2774)
decision, extended (#2777)
decision, extended (#2781)
decision, extended (#2902)
decision, extended (#2960)
decision, extended (#2978)
decision, extended (#2999)
