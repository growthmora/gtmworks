| `stored-cards-off.spec.ts` | gtmworks's own cards are gone (#1059, spec #1054): a stored question, a handed step and a permission request are written straight into `reply_cards`, which the database still returns to Omar from `waiting_list`; "Waiting on you" neither lists nor counts them, in its column (its empty note shows), in the sidebar's poll and on Numbers. The conversation's own question and permission request are the Engine's live turn (conversation-steer.spec.ts, components/permission-card.test.tsx, components/question-card.test.tsx). | — | components/approval-queue.test.tsx (each stored kind left out) | new (#1059) |

## Cases

| `stored-cards-off.spec.ts` "a stored question, handed step and permission request, written straight into the database, are neither listed nor counted in Waiting on you" | stays | The database and the reader together (#1059): waiting_list still returns each stored kind, and the page, the sidebar's poll and Numbers leave every one out. |
