file: `quarantine.test.mjs`
promise: A test whose failure fails the merge queue's groups of 2 different pull requests inside 4 hours is quarantined from the queue until its fix merges (#2747): the groups' shard reports name the failed tests, a group's branch names its pull request, and a test is due when 2 or more pull requests' groups failed it, it is not listed and it has an open `flaky` issue (one with none, one failed group, two groups of one pull request and a failure older than 4 hours are not).
promise; the list, `tests/quarantine.json`, holds 10 entries at most, each a spec file and title, an issue and an ISO date, a test once; an entry older than 7 days is stale (#2747).
promise; the queue's browser run, and only it (`GTMWORKS_QUARANTINE=true`), leaves a listed test out by its file and exact title through Playwright's `grepInvert`, while the same config lists it for every other run; every committed entry names a test Playwright lists (#2747).
promise; `watch`, with a stand-in `gh` and a local remote, opens one pull request that adds the test, never closes its issue, asks for `check` on the branch and arms auto-merge; it opens nothing for one failed group or a test with no flaky issue, comments on the issue when the list is full, and leaves a test an open quarantine pull request already adds (#2747).
promise; `expire` reopens the issue of an entry older than 7 days at `priority:p0` and `ready-for-agent` with one comment and fails the run, and does not comment again on an issue that is so already (#2747).
promise; `check-pr` fails a pull request that closes a listed test's issue and keeps its entry, and one that removes an entry without closing its issue; the fix passes (#2747).
promise; the run summary lists each skipped test with its issue; the workflows set the queue's variable on the browser shards and the chat's open time only on a `merge_group`, and hold only the permissions they need (#2747).
runtime: 10 s
also guarded by: `ci-verdict.test.mjs` for `check`
decision: new (#2747)
