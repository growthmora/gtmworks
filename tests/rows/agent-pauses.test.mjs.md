file: `agent-pauses.test.mjs`
promise: gtmworks pauses a Company's Agents, or one, through the Engine's own stop, keeps who pressed, when and why, hears of the main Agent's own, and leaves what it kept when the Engine is away (#5938).
runtime: 0.3 s
also guarded by: supabase/tests/agent_pauses.sql (what the database writes of it); plugin-pause.test.mjs (the Engine's side); agent-pause.spec.ts (the route and the screens)
decision: new (#5938)
