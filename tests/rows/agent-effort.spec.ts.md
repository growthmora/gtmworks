file: `agent-effort.spec.ts`
promise: The Owner picks one of the Engine's eight thinking levels under the Agent's model rows and saves it with the bar; the Agent's own profile holds it, every key it did not change stays, and the Company log has one row with the old and the new level; reloaded, the page shows what the Engine kept.
promise: "Subscription and models" reads each Agent's level beside its model, and the Owner picks and saves the Company default for a new Agent, offered once to the Agents still on the old level.
promise: A Manager reads the level as a fact with no control and the server refuses their save.
promise: (#179, #3986)
runtime: —
also guarded by: agent-effort.test.mjs (the service)
also guarded by; components/agent-effort.test.tsx (the control, its line and its arrows)
also guarded by; supabase/tests/agent_effort.sql (each Role and the log row)
decision: new

## Cases

| `agent-effort.spec.ts` "the Owner picks a level, saves it with the bar, and the Engine and the log hold it with the old and the new" | stays | A real save through the page and the route onto the Agent's Engine profile (#179): the eight levels with the reference's line for the four it words, the Owner's choice saved with the bar, the profile keeping every other key, one log row with the old and new level, and the saved level read back after a reload. The service: `agent-effort.test.mjs`; the control: `components/agent-effort.test.tsx`. |
| `agent-effort.spec.ts` ""Subscription and models" reads each Agent's level beside its model, and the Owner picks and saves the Company default, offered once to the agents still on the old level" | stays | A journey through the server across two Agents at different levels (#179, #3986): each "Each agent" row reads its own profile's level, and the Owner chooses High in the Company default's radios, saves it, sees the offer to apply it with both overrides unticked, and dismisses it. |
| `agent-effort.spec.ts` "a Manager reads the level as text, and the server refuses their save" | stays | Permissions through the page and the server (#179): a Manager reads the level as text with no control and no bar, and the route refuses their save, leaving the Engine as it was; `supabase/tests/agent_effort.sql` checks each Role in the database. |
