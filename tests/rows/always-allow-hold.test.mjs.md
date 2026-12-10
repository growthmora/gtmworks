file: `always-allow-hold.test.mjs`
promise: An Always allow pressed in a Conversation is handed to the Engine only under the Agent's hold, the one a revoke takes, on the fake Engine server (#1125): while a revoke holds the Agent it is refused with a try-again line and nothing reaches the Engine or the person's record, and once the hold ends the same press is taken and recorded and its own hold ends; Allow once and Don't allow are not held back and take no hold; a revoke started while an Always allow is held open at the Engine waits for it, and the list then holds the allowed entry and lacks the revoked one; a delivery whose socket was cut before the Engine answered keeps its hold to run out by itself; an Always allow on a flagged command several rules matched records each key the Engine kept (#1188).
promise: Since #1511 each request is a Turn's on the socket fake.
runtime: 2 s
also guarded by: standing-permissions.test.mjs (the revoke)
also guarded by, supabase/tests/standing_permissions.sql (the hold in the database)
decision: new (#1125)
