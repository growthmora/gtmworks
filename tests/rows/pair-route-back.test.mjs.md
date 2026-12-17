file: `pair-route-back.test.mjs`
promise: the pair proof routes the gateway away from a failed candidate that still answers before it stops it, and kills a frozen one first (`scripts/pair-route-back.mjs`, #3651).
runtime: 0.1 s
also guarded by: pair-gateway.test.mjs, `./ci.sh install pair-handoff`
decision: new
