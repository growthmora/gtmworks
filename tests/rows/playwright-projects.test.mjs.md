file: `playwright-projects.test.mjs`
promise: Screens run first on the seed, functional next, first run last, and a failure in one group hides none of the others; the real config retries once on CI and never locally; the chat's open time runs alone after every functional test locally and is left empty where the shards run (`GTMWORKS_HOSTED_ELSEWHERE`)
promise, so its own job runs it; the seven shards, each the spec files `scripts/browser-shards.mjs` gives it run as CI runs it (four lanes, the shard's JSON report file set, which the split leaves unwritten)
promise, and the `chat-open` job together list every browser test that runs on a pull request exactly once (#335, #404, #421, #653).
promise: One shard is split and listed by the real commands, the others worked out from one listing by the same code, so a round of the repeated changed tests fits its limit (#5910).
runtime: 15 s, its cases at the same time (#258)
also guarded by: —
decision: keep
decision, extended (#421)
