file: `plan-board-acts-settled.test.mjs`
promise: A Plan board that says it has settled is not drawn again by the person's own AI acts (#4483)
promise, the board's page in node with its areas started, as an Administrator with an act they have not decided opens it: a board whose read says they have acts stays busy until those are drawn; a read of them that fails leaves it settled as it is, and the one after it holds it again, as does the one sent when an act asked meanwhile makes a read stale; the reads that follow a working act never make it busy.
runtime: 1 s
also guarded by: plan-board-live.spec.ts (an Administrator's board with no act, drawn once in a browser)
also guarded by, plan-board-ai-acts.spec.ts (what the board's read says, from the real database)
decision: new (#4483)
