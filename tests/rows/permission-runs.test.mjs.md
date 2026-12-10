file: `permission-runs.test.mjs`
promise: The Conversation route that takes a press on a request to allow an action (#163) logs no request body, and a failure only as a fixed line.
runtime: 0.1 s
also guarded by: supabase/tests/permission_requests.sql (the claim, the roles, the closing and the log row)
decision: new
decision; the Conversation's old-record tests left with it (#883)
decision; the note's and the channel's Run cases left with the Channel run layer (#922)
