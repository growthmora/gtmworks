file: `smoke.test.mjs`
promise: The fast gate's browser smoke set is one list, `tests/smoke.json` (#2800, decision 0175): a few spec files that exist, each saying what it covers, together covering sign-in, a Conversation where the Agent replies and the day's main flow; a list that is not JSON, is empty, names a file outside `tests/`, under the proxy suite, in a job of its own, twice or not at all is refused
promise; and the `smoke` job runs it through `./ci.sh smoke` with the quarantine applied in the queue (#2747), keeping its report as `browser-times-smoke` for the flaky record and the quarantine watch.
runtime: 0.2 s
also guarded by: `ci-verdict.test.mjs` (`check` reads the smoke job)
decision: new (#2800)
