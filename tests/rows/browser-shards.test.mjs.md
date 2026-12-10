file: `browser-shards.test.mjs`
promise: The browser shards split by measured time, not by test count (#653): every spec file goes whole to one shard, the slow conversation and Engine files that sit side by side in file order land apart, and each shard's length is worked out as Playwright runs it (a file in order holds one worker, a parallel-mode file spreads its tests, the first-run files run after every other file)
promise; a file with no measured time counts as the middle one, and the same files give the same split.
promise: The measured times are each file's seconds from the shards' JSON reports, retries included, and name only spec files the suite has.
promise: A shard that spends time before its spec files (shard 1, on the proxy suite) takes less of them, and a file in two runs' reports counts its mean.
promise: `playwright-projects.test.mjs` runs the real split as CI does and holds that the seven shards run every test once.
promise: `ci-verdict.test.mjs` holds how `ci.sh integration` turns `--shard=<i>/<n>` into that shard's files.
promise: `./ci.sh integration --light`, run by hand, picks the same suite's specs by their imports instead (#2364): a changed spec runs alone, a changed helper runs the specs that import it directly or through another module, and a browser-area file no spec imports runs every spec, as an empty list does.
promise: The names it counts are the suite Playwright lists where the shards run.
promise: A missing or broken times file counts as no measured times, so the shards it promotes to still select their files.
promise: (#653, #2364)
runtime: 0.1 s
also guarded by: —
decision: new (#653)
