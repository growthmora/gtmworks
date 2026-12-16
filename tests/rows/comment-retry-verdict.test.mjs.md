file: `comment-retry-verdict.test.mjs`
promise: The checks of a Plan board comment sent again after its answer was lost (#3522), each with a passing control and a deliberately broken counterexample it catches, on fixed fixtures
promise: a comment written twice, its history entry written twice, its notification told twice, or attempts answered with different comments fail; a refused attempt that was answered, named a comment or changed a count fails; missing evidence is inconclusive, never a pass.
runtime: 0.1 s
also guarded by: plan-board-comment-retry.spec.ts (the same checks on the lane's real database)
decision: new (#3522)
