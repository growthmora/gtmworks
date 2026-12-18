file: `agent-models.spec.ts`
promise: On the app (#29): the Owner gives a provider key, which reaches the Engine's space and is never drawn again, applies the Company's default model (#938: written to every Agent's profile after a confirmation naming them, never the shared space, nothing stored) and chooses one Agent's own model (written to that Agent's profile, read back, logged, counted as differing)
promise, and reads every Agent's sub-agent settings (#1055: every Agent has them, and no page draws a switch)
promise, each model save checked for the provider and model the Engine's profile holds, since the page names only the model (#2939)
promise; a Manager and a Viewer read every key state and model with no control, and the server refuses their change.
promise, the Writer's own choices are read once the Owner reaches for its picker (#2997).
runtime: —
also guarded by: agent-models.test.mjs (the calls and profiles)
also guarded by; supabase/tests/agent_models.sql (the permission per Role and the log rows)
decision: extended (#2997)

## Cases

| `agent-models.spec.ts` "the Owner gives a provider key and the Engine holds it; the page never draws it" | stays | A Role's path through the server, and no credential on the page: only the whole app has the Engine the Owner's key is handed to, the key is never drawn again, and the section reads it from the Engine. |
| `agent-models.spec.ts` "the Owner applies the Company default and chooses one Agent's own model, each read back and logged" | stays | A journey across the Engine and the database: only the whole app writes a model to each profile it names, never the shared space, stores no choice and reads the log rows back (#938). |
| `agent-models.spec.ts` "the Owner changes the main Agent's model from its own page; it stays until the default is applied again" | stays | A journey across the Engine and the database (#425, #938): only the whole app writes the main Agent's model to its `co-` profile from its own page, stores no choice, and writes over it only when the Owner applies the default again. |
| `agent-models.spec.ts` "no Agent draws a sub-agents switch, every Agent has the Engine's sub-agent settings, and an old cached write changes nothing" | stays | A Role's path through the server and a change only the app makes: #1055 removed the switch for every Agent, a Manager reads the settings with no control, and the server refuses an old cached switch write; the Engine's settings themselves are guarded by `agent-models.test.mjs`. |
| `agent-models.spec.ts` "every provider and subscription shows its logo from the install" | stays | What only the built app serves (#424): the logo files come from the install's own `public/` in the real image, no image is asked for from outside, and both themes are drawn; the rows and their names are guarded by the component tests. Changed (#3700): in the one dark theme (ADR 0070). |
| `agent-models.spec.ts` "a model choice is marked and says Saving at once while the Engine writes it, then is confirmed with no page read" | stays | What only the whole app shows (#661): a real Engine write held 3 s behind the route, the row marked within 150 ms timed in the browser, the router's own page reads counted after the save, and the server's agent_setting_saved line read from its log. |
| `agent-models.spec.ts` "a model save the Engine refuses puts the row back on the old model and says why" | stays | A failure only the whole app makes (#661): the Engine refuses the write behind the route's read-back, and the page goes back to the model the Engine still holds, with its error. |
