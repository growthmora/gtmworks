file: `repeat-tests.test.mjs`
promise: A pull request's first `node` shard repeats the node and component tests it adds or changes, ten rounds with no retry and none begun after two minutes: component tests as ten copies side by side, node tests at a low priority beside a busy process on every core; the first red round fails the job with its output, and the browser is restored only for a component test (#4182).
promise: A round stopped by the step's limit with no test failed is named as that, not as a test that fails now and then (#5910).
runtime: 1 s
also guarded by: —
decision: new (#4182)
