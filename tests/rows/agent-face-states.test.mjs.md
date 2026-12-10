file: `agent-face-states.test.mjs`
promise: The server reader of the one state read (#699): each Agent the reader sees carries its one state (waiting, working, stuck, asleep, idle)
promise, whether it also works, where it failed while stuck (a Conversation; a failure the database still places in a Channel names none, #923)
promise, and the times asleep is read from; an Agent the read left out, or a read that failed, is idle; opening a place marks its failure seen and opening a chat wakes the Agent, for the reader; the browser is given each state alone; a Routine the web server read as running makes its Agent working unless something waits on the reader, and its failure stays openable (#1035).
runtime: 0.1 s
also guarded by: supabase/tests/agent_face_states.sql (what the read tells each reader: another Member's private Conversation busy only, a hidden Agent, another Company, a Viewer, a failure seen by one Member and not another, stopped against failed, the previous release's read kept)
decision: new
