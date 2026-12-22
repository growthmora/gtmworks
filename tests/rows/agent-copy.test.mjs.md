file: `agent-copy.test.mjs`
promise: Copying an Agent from one Company to another as a file (#3998)
promise: An Administrator exports an Agent and the file holds only its instructions, own Skills and portable settings, never a key, sign-in, Conversation, memory, uploaded file, Company knowledge or person's data; an Administrator imports it as a new Agent in another Company with its instructions, own Skills, allowed settings, target Company shared Skills and Run key, no connected App and no active Routine, and both Companies log who did it and when; every other Role is refused, an untrusted file is refused or filtered, an existing name is never overwritten, and every temporary Engine file and half-made profile is removed after success and failure.
runtime: 0.1 s
also guarded by: supabase/migrations/20270803039980_agent_copy.verify.sql (the database functions' refusals and grants)
also guarded by; tests/rows/agent-copy.spec.ts.md (the screen and the routes)
decision: new (#3998)
