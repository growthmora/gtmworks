file: `browser-shard-times.json`
promise: data: each browser spec file's measured seconds, summed over its tests and their retries, from which `scripts/browser-shards.mjs` splits the ten shards (#653, #710, #755)
promise; `node scripts/browser-shards.mjs times <times.json>...` writes it again from a run's `browser-times-<i>` artifacts; written as the mean of runs 45664486098, 45668614439, 45673930434 and 45678780051, the first four with the suite's current files after #753 (#755).
runtime: —
also guarded by: browser-shards.test.mjs
decision: new (#653)
decision, refreshed (#755)
