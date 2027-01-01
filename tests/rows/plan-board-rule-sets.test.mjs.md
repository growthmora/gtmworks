file: `plan-board-rule-sets.test.mjs`
promise: The ready-made sets of rules, and the reviewer's answers that no rule routes (#5841)
promise, without a database or a browser: each set makes the rules of its row on the lists it was given and no other, says which answers it leaves, and needs a list for each part; an answer is unrouted until a rule that is on and hears the reviewer moves the card for it; the rules of a list are its own and those of any.
runtime: 0.1 s
also guarded by: plan-board-review-rules.spec.ts (the sets made on a board and run)
decision: new (#5841)
