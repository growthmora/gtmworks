file: `plan-board-review-rules.spec.ts`
promise: A rule or a button sends a card's content to the board's reviewer as it stands, once, and says what was missing (#5841)
promise: Through gtmworks's gate on the real database: the same content is one submission however often its card comes in, no rule gives or changes an answer, a card another rule or a button moved in is not sent and says so, rules that send to each other end, a board without a reviewer keeps no such rule, each ready-made set makes its rules on lists of any name, and what was made before reads as it did.
runtime: 1 min
also guarded by: plan-board-rules.test.mjs (the action's shape), plan-board-rule-sets.test.mjs (the sets), plan-board-stages.spec.ts (a rule on an answer)
decision: new (#5841)

## Cases
| `plan-board-review-rules.spec.ts` "through the gate, a card moved into a list is sent once for the same content, one with something missing is not and says what, and no rule touches an answer (#5841)" | stays | The move, the worker's pass, the submission and its answer are rows of the real database. |
| `plan-board-review-rules.spec.ts` "through the gate, a card another rule or a button moves in is not sent and says so, rules that send to each other end, and a button sends the cards it can (#5841)" | stays | Whether a rule hears another's move, and what a button's run sends, are decided in the run's own transaction. |
| `plan-board-review-rules.spec.ts` "through the gate, a rule that hears content submitted runs for a person's submission and never for a rule's (#5841)" | stays | The rule hears the board's real activity. |
| `plan-board-review-rules.spec.ts` "through the gate, no rule that sends to review is saved on a board without a reviewer, and one whose reviewer left says so (#5841)" | stays | The reviewer is read from the board's members as the rule is saved and as it runs. |
| `plan-board-review-rules.spec.ts` "through the gate, each ready-made set makes its rules on lists of any name, all or none, and a board has none until one is added (#5841)" | stays | The set is made in one transaction, and its rules run on the real database. |
| `plan-board-review-rules.spec.ts` "the migration moves no card and changes no submission, answer, rule or log of the version before, which read as they did (#5841)" | stays | The migration is run by Postgres on rows of the old shape. |
