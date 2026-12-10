file: `kanban-card-rows.test.mjs`
promise: The rows gtmworks keeps beside a Company's Cards (spec #831, #836, #2162) are checked by the worker's slow drift check (ADR 0031 item 4) on the wire fake: each board's rows are read and checked against that board's Tasks, a row whose task is gone from its own board is forgotten while one of a Card still there, archived or not, stays, a board's rows whose board was removed for good go with it, and a row of an archived board, which cannot be read, is left as it is; the board being only read; the check runs once every five minutes, not on every pass; an Engine that does not answer or refuses its key forgets nothing, and one waiting out a failure is not asked.
runtime: 0.3 s
also guarded by: kanban-new-card.spec.ts (a page read keeps the row, the check forgets it, on the whole app)
also guarded by; supabase/tests/kanban_cards.sql (only the worker lists and forgets rows)
decision: new (#836)
