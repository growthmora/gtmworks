file: `conversation-writers.test.mjs`
promise: Two people write in one Conversation and the Engine writes the session's rows again in the middle of a Turn: each message still names its own writer on the page and to the acts of its Turn, and a reaction pressed on a reply by the row it was drawn on is kept on the row that holds it now; a record with no uid is found by its row, never one that names another message's uid (#4482).
runtime: 1 s
also guarded by: conversation-turns-rows.test.mjs (the message itself on its new row), supabase/tests/conversation_writer_rows.sql (the records' own functions)
decision: new (#4482)
