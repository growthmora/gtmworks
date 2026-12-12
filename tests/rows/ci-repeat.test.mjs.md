file: `ci-repeat.test.mjs`
promise: A manual run's `repeat` input is a list of `<spec file>[:<grep>]` entries, a grep may hold spaces (#2566), and a plan past GitHub's 256 matrix jobs fails naming the limit (#2865).
promise: Each shard gets its entry's file as an escaped path filter, its `--grep`, and `--repeat-each=<n>` with `--retries=0` and `--trace=retain-on-failure`; `repeat_each` defaults to 20 and is a whole number (#2566).
promise: The workflow takes `repeat` and `repeat_each`, runs the shards the planner counts, skips every other stage on such a run, and `ci.sh` swaps the shard's spec files and the proxy suite for the entry (#2566).
promise: The planner gives no shard more than 35 minutes of tests: an entry's repeats split across shards by the file's measured time on four lanes, adding up to `repeat_each`, an unmeasured file counted as 900 s a pass (#2865).
promise: A manual repeat leg is named `repeat (<n>)`, never the queue's `integration (<n>)`, and keeps no `browser-times-*` timings (#2680).
promise: `CI_REPEAT` follows the planner's answer, and a manual run whose `repeat` the planner rejected starts no shard (#2680).
runtime: 0.5 s
also guarded by: —
decision: new (#2566)
decision, extended (#2680)
decision, extended (#2865)
