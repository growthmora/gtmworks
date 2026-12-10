file: `one-at-a-time.test.mjs`
promise: The per-Company queue (#436): work for one key runs after the work before it has ended, a failure included, other keys do not wait, and one Company spelled in two letter cases is one queue for its Engine setting writes, and an Agent page field's save takes the same queue, so an overlapping save cannot read another's half-done Engine write and log the wrong value before it (#1545).
runtime: 0.1 s
also guarded by: agent-models.test.mjs (the races it prevents)
decision: new
