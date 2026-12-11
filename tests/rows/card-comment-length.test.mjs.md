file: `card-comment-length.test.mjs`
promise: The Card's comment, its answer and its Send back reason, past 20,000 characters, are answered `cardTooLong` by the real routes, never `cardInvalid`, before either route asks for a Card or reaches the Engine, a 64,001-character text and a body past the 124,096-unit envelope included; a 20,000-character text whose JSON escapes pass the old 64,000-unit envelope is not refused as too long (#1745).
runtime: 0.3 s
also guarded by: company-card-talk.test.mjs and company-card-review.test.mjs (the limit in the Engine write)
also guarded by, kanban-card-talk.spec.ts and kanban-card-review.spec.ts (the boxes on the page)
decision: new (#1745)
