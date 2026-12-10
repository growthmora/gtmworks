file: `plugin-agent-saves.test.mjs`
promise: #1568 (ADR 0046): the plugin's post_tool_call hook keeps each save an Agent makes by itself as an act on its own profile, naming no person: a Skill learned, improved or removed with Hermes's skill_manage (the operations array, the older flat shape and a sole delete, one act per Skill per call, the Skill named without its category)
promise, and a memory save naming only its store, never the note.
promise: A call that failed, a write staged for an approval, an answer that is not JSON, a name Hermes would refuse and any other tool keep nothing.
promise: Runs the plugin's Python on a real profile folder and act store with stand-ins for the Engine's own modules.
runtime: 0.3 s
also guarded by: tests/agent-acts.test.mjs (the reader writes each act once, under the Agent)
also guarded by; supabase/tests/agent_saves_log.sql (the row)
decision: new
