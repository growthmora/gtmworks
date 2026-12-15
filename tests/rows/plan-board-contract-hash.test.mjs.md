file: `plan-board-contract-hash.test.mjs`
promise: `addons/plan-board/contract-hash.mjs`, which the gate and the Add-on both import (#3429), holds the sha256 of `contract.mjs` as committed, so a change to the contract that is not written again by `node scripts/plan-board-contract-hash.mjs write` fails here.
runtime: 0.1 s
also guarded by: —
decision: new (#3429)
