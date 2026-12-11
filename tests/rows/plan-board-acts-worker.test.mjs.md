file: `plan-board-acts-worker.test.mjs`
promise: The worker's pass over the AI acts on Plan cards (#1385, `lib/plan-board-acts.mjs`)
promise, with its database and the Engine stood in: one act starts one Run of the Company's main Agent on its profile in a session named for the act, after the grant's hash, the Agent it starts with and the words it is asked are kept, whether its grant still answers is read again and the grant handed to the plugin with the act's card, or its list for a card made from an image; each act's words ask for its own answer from the suggestion tool and say the Agent changes nothing itself; a Run that ended closes its act as completed, failed, or noModel when the Engine had no model sign-in, and takes its grant back; an act no longer allowed is closed as refused and nothing starts.
runtime: 0.2 s
also guarded by: plan-board-ai-acts.spec.ts (the real worker and Engine stand-in)
also guarded by, supabase/tests/plan_board_agent_acts.sql (what the worker reads, the grant)
decision: new (#1385)
