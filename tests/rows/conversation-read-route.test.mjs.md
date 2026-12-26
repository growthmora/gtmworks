file: `conversation-read-route.test.mjs`
promise: The read mark a page makes by itself marks only the signed-in person's own Conversations, with the activity time each was shown (#5250).
promise: A page drawn for another person, an outsider, a bad body and a database that cannot answer say so, and refused marks never reach the database (#5250).
runtime: 0.5 s
also guarded by: supabase/tests/conversation_pin_read.sql (the database's own function)
decision: new (#5250)
