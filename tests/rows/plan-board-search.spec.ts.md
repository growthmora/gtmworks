file: `plan-board-search.spec.ts`
promise: The search page's saved searches (#1865)
promise, with the Add-on on each lane's database through its own role (scripts/web.sh, scripts/local-db.sh).
promise: At the Add-on's HTTP interface through gtmworks's gate: a search is saved as the form writes it (the words trimmed, then the filters in the form's order, a default left out)
promise, and the same search however its address was written is kept once; a search longer than a save keeps once percent-encoded is refused; what the search refuses (no words, an unknown filter, too long) a save refuses; another person of the Company, a Company Viewer and a Guest each see only their own and are refused another's (404)
promise; someone with no person at the gate has none; the 51st is refused (409) while one already saved is still kept once, and a deleted one is gone and makes room.
promise: In the browser, in English and in Arabic right to left: a Member searches with archived cards and a sort, saves it ("This search has been saved.")
promise, sees it under Saved searches with "This is a saved search" in the button's place, searches something else (words typed but not searched offer no save) and opens it again with the same words, filters and results, and deletes it by its "Delete saved search {query}" button, gone after a reload.
runtime: 30 s
also guarded by: plan-board-erase.spec.ts (saved searches erased with the Company)
decision: new (#1865)

## Cases
| `plan-board-search.spec.ts` "through the gate, a person's saved searches are their own: kept once each, at most 50, and another's refused (#1865)" | stays | Whose saved search it is, and the Company's policy on its row, are the Add-on's schema on the real database, read through the gate's person and Role, a Guest's included. |
| `plan-board-search.spec.ts` "a Member saves a search with its filters, opens it and deletes it (#1865)" | stays | The search page's address, its form and what is drawn are the browser's, through the gate. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-search.spec.ts` "a Member saves a search with its filters, opens it and deletes it, in Arabic (#1865)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-search.spec.ts` "a Member saves a search with its filters, opens it and deletes it (#1865)" keeps the proof. |
