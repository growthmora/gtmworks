file: `conversation-branch-adoption.test.mjs`
promise: A branch's Engine copy left with no Conversation row (#1694) is adopted by the worker's slow check on the wire fake, with a database standing in for the worker's: a branch over an hour old whose parent a row holds gets the parent's person and Agent, while a fresh one, a parentless one, one whose parent no row holds, a compression continuation and one a row already holds get none; two passes at once make one row; a person who may not write leaves the Engine copy and its session, and the next pass adopts it once they may; an Engine that does not answer or a profile list that cannot be read changes nothing; nothing is deleted on the Engine; the check runs once every five minutes.
promise: A profile of thousands of sessions is read for its newest, where a branch an hour old is, and its Engine is not taken for one that does not answer.
runtime: 0.2 s
also guarded by: conversation-branch.spec.ts (the press after adoption)
also guarded by; supabase/tests/conversation_branch.sql (the row's rules and the adopted id)
decision: new (#1694)
