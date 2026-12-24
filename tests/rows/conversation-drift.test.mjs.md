file: `conversation-drift.test.mjs`
promise: The rows gtmworks keeps for Conversations (#881, spec #864) are checked by the worker's slow drift check (ADR 0031 item 4) on the wire fake: a row whose session is gone from the Engine is forgotten and one whose session is still there, archived or not, stays, the list being only read and each session it did not show confirmed missing on its own; a session the paged list missed while the Engine still holds it keeps its row; a row whose Agent is gone from gtmworks is forgotten without asking; an Agent deleted on the Engine has every row of its forgotten, once every five minutes; an Engine that does not answer or refuses its key forgets nothing, and one waiting out a failure is not asked.
promise: The rows' sessions are asked for by their ids, so a profile of thousands of sessions is checked as any other; an Engine whose plugin cannot be asked so forgets nothing and is asked again at the next pass.
runtime: 0.3 s
also guarded by: conversation-list.spec.ts (the lists drop them at once)
also guarded by; supabase/tests/conversation_list.sql (only the worker lists and forgets rows, and a row the old record holds is kept)
decision: new (#881)
