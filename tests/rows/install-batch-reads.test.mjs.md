file: `install-batch-reads.test.mjs`
promise: #4147: the install proof's comparison of the plugin's batch route with each of the Engine's routes alone (`lib/install-batch-reads.mjs`) reads each route alone before and after the batch: where the two are the same the batch's status and body must be that answer, and a different one fails at once; only a path whose own answer moved between them (a model list Hermes was still fetching) is asked again, for a bounded number of rounds, after which it fails naming the path; an answer missing or out of its place fails.
runtime: 0.1 s
also guarded by: scripts/check-install-main-agent.mjs (on the pinned Engine, in the agents area)
decision: new
