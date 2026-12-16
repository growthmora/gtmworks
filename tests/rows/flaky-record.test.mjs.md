file: `flaky-record.test.mjs`
promise: A browser test that passed only on its retry is a recording, titled with its file and name: no flaky test records nothing, a test that failed outright is not recorded here, the same test in two shards is one record naming both, and its comment holds the run, each shard and the failure's first line; the command reads every shard's report and leaves out a shard that wrote none.
promise: One problem, one issue (#2544): a test is recorded on the issue whose title is its own, or whose `## Also records` list holds its title (with or without the trailing `(#n)`, in CRLF text too); a title in neither has no issue; a title that matches one issue's title and another's list goes to the title match, and of several the oldest wins.
promise: (#1220)
promise; every recording goes to one closed ledger issue, written as a readable comment that gives its recordings back (a failure holding `-->` or a backtick included), split under GitHub's limit, each recording counted once by its run and test (#2902).
promise; a first and a second recording within 7 days open no issue, and the third opens one, `flaky` and `ready-for-agent`, naming the three, with a later recording commented on it; a due test with an issue, open or closed, by its title or its `## Also records` line, has that issue reopened or readied and none opened, and an issue someone holds is left to them; an open issue wins over a closed one and a closed one over a duplicate (#2902).
promise; a person's close counts only the recordings after it, while the one-time move's close counts them all; a recording within 7 days of a fix's close (its `Fix closed:` stamp; a close as completed with no stamp is no fix) reopens the issue as `ready-for-agent` with one comment that the fix did not hold, and after 7 days only counts in the ledger (#2902); a recording is dated by when its run began, so a run begun before the fix's close, its recorder running after it, never reopens the issue, and a run GitHub cannot date is dated when recorded (#3529).
promise; an open issue whose body carries a `Fix closed:` stamp counts only the recordings after it, so #2466's 12 recordings from before its fix's close do not ready it (#2927).
promise; a reopen takes the one-time move's marker out of the issue, and only a close as not planned within the hour of the marker counts as the move's (#2960).
promise; a ledger comment counts only when the workflows' bot wrote it; the reopen of a moved issue reads its body again just before it; a recorder comment names its test in a hidden line (#2978).
promise; a long title is cut without splitting a character and is well formed, so its marker always encodes; only a comment's last line is its marker, so a failure line quoting another test's marker names nothing (#2999).
promise; two runs recording at once, with a stand-in `gh`, lose no recording and leave the due test one open issue; no step turns the run red, and a step that fails leaves the next one running; a fix's close stays closed, since no workflow on a close reopens a flaky issue (#2902).
runtime: 3 s
also guarded by: `public-tree.test.mjs` for the job's place in CI
decision: new (#1220)
decision, extended (#2398)
decision, extended (#2544)
decision, extended (#2902)
decision, extended (#2960)
decision, extended (#2978)
decision, extended (#2999)
decision, extended (#2927)
decision, extended (#3529)
