file: `plugin-agent-removal.test.mjs`
promise: #1136 (spec #1124): the main Agent removes an Agent for an Administrator, after asking once.
promise: The plugin's removal tool, imported with a stand-in `hermes_cli.profiles` and its own store on a file of the test's: outside an Administrator's private Conversation with the main Agent it refuses, it refuses to remove the main Agent and says why, its first call removes nothing and says what goes for good, a second call in the same turn removes nothing, even when the Administrator wrote again while it ran, a turn no new message started removes nothing, a call naming another Agent removes nothing and asks for that one, and only a call in a later turn, kept by the plugin's `pre_llm_call` hook under a newer mark, removes the Agent named in the call before it, deleting its profile with the Engine's `delete_profile` and keeping the act gtmworks reads.
runtime: 0.1 s
also guarded by: scripts/check-install-main-agent.mjs (the same on the pinned Engine, in the install proof's agents area)
also guarded by; supabase/tests/main_agent_removal_acts.sql (gtmworks's rows and the Activity log)
also guarded by; tests/agent-acts.test.mjs (gtmworks reading the act)
decision: new
