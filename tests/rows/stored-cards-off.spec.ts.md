file: `stored-cards-off.spec.ts`
promise: gtmworks's own cards are gone (#1059, spec #1054): a stored question, a handed step and a permission request are written straight into `reply_cards`, which the database no longer returns to Omar from `waiting_list` (#1093)
promise; "Waiting on you" neither lists nor counts them, in its column (its empty note shows)
promise, in the sidebar's poll and on Numbers.
promise: The conversation's own question and permission request are the Engine's live turn (conversation-steer.spec.ts, components/permission-card.test.tsx, components/question-card.test.tsx).
runtime: —
also guarded by: components/approval-queue.test.tsx (each stored kind left out)
decision: new (#1059)

## Cases

| `stored-cards-off.spec.ts` "a stored question, handed step and permission request, written straight into the database, are neither listed nor counted in Waiting on you" | stays | The database and the reader together (#1059): waiting_list no longer returns each stored kind (#1093), and the page, the sidebar's poll and Numbers leave every one out. |
