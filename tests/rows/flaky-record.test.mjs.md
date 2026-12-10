file: `flaky-record.test.mjs`
promise: A browser test that passed only on its retry is recorded in one issue labelled flaky, titled with its file and name: no flaky test records nothing, a test that failed outright is not recorded here, the same test in two shards is one record naming both, and the comment holds the run, each shard and the failure's first line; the command line reads every shard's report and leaves out a shard that wrote none.
promise: An open flaky issue closes by itself after 7 days without a repeat (#2398): only one labelled needs-info, held by no ready or priority label, and with no update for 7 days is closed, and the command line leaves out one this run recorded.
promise: (#1220)
runtime: 0.1 s
also guarded by: —
decision: new (#1220)
decision, extended (#2398)
