file: `agent-instructions.test.mjs`
promise: An Agent's standing instructions are read from its own Engine profile outside the team's rules section, with the section's size and the limit the Engine loads; the Owner's save writes the profile and logs one row with the field and no text; an Agent on the Company's shared profile, a Manager's refusal and a bad request are refused before the Engine is asked; text over the size is `tooLong` and logs nothing, and a refused or failed Engine is that state.
promise: (#176)
runtime: 0.2 s
also guarded by: agent-instructions.spec.ts (the page and the route)
also guarded by; supabase/tests/agent_instructions.sql (the Owner alone, per Role, and the log row)
decision: new
decision, extended (#2538)
