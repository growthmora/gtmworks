file: `pair-route-back.test.mjs`
promise: the pair proof tells a failed candidate that still answers to stop before it routes the gateway away from it, so it takes nothing more and finishes what it began, then waits for it; a frozen one it kills first (`scripts/pair-route-back.mjs`, #3651).
runtime: 0.1 s
also guarded by: pair-gateway.test.mjs, `./ci.sh install pair-handoff`
decision: new
