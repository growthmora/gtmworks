file: `plan-board-copy-requests.test.mjs`
promise: A copy's request key (#1814)
promise, the store without its database: a single copy sent twice with one key makes one card and one activity entry and the second answer names the same card; a bulk copy of several cards sent twice with one key makes each copy once and the second answer names the same copies; another person's request with the same key does not get the first person's result; a saved copy on a board the person no longer reads is named by its id alone; and a copy sent with no key is made as before, while a key that is not a uuid is refused.
promise: A copy keeps its Custom Fields' values only when they are kept, a bulk copy keeping them as before, and a part no copy has is refused (#2940).
runtime: 0.1 s
also guarded by: plan-board-card-actions.spec.ts (a copy whose answer is lost and is sent again from its form, through the gate)
decision: new (#1814)
decision, extended (#2940)
