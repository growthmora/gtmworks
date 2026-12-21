file: `agent-settings.spec.ts`
promise: The Owner and a Manager save an Agent's About on its own Engine profile, each save one row of the Company log; Cancel restores the saved words; while the draft differs a section, "All agents", the Memory tab and a rail place keep the page, flash the bar and focus Save; a Contributor reads it read only and the server refuses their save.
promise: Name and Role are read-only rows.
promise: (#161)
runtime: —
also guarded by: agent-about.test.mjs (the service)
also guarded by; components/agent-settings.test.tsx (the bar)
also guarded by; supabase/tests/agent_settings.sql (each Role and the log row)
decision: new

## Cases

| `agent-settings.spec.ts` "the Owner edits About, cancels back to the saved words, saves, and each save is one row of the log" | stays | A real save through the route onto the Agent's Engine profile, and permissions: the Owner sees the read-only Name and Role rows, About is written on the profile's description route and the Engine's answer is what the page keeps, Cancel puts the saved words back, and each save is one log row with its actor and field. `hermes-agent-about.test.mjs` guards the driver's answers and `agent-about.test.mjs` the service. |
| `agent-settings.spec.ts` "while the draft differs, a section, "All agents", the Memory tab and a rail place all keep the page" | stays | Every way out of the page while the draft differs (a rail place in reach beside Settings since #3812, which have no close): the page stays, the bar flashes and Save takes the focus, with the nudge; once the draft is cancelled the same ways leave. `components/agent-settings.test.tsx` guards the same in the component. |
| `agent-settings.spec.ts` "a Manager saves About; a Contributor reads it and the server refuses their save" | stays | Permissions through the page and the route: a Manager saves, and a Contributor reads the same page read only — the line saying who changes an Agent's settings, no field and no bar — and the route refuses their save. `supabase/tests/agent_settings.sql` checks each Role in the database. |
| `agent-settings.spec.ts` "a key pasted into About or How it works, and a body past the page's cap, are refused before anything is written" | stays | A key pasted into About or How it works is refused by the route before any Engine write, as the note and Skill writes refuse one, and a body past 600,000 characters is refused too; the Agent's Engine profile keeps its description. `lib/secret-text.mjs` is the same list the database checks. |
| `agent-settings.spec.ts` "a saved About shows on the Agent's chat page, its panel and the Agents list" | stays | A journey across screens after a real save: the About written to the Agent's Engine profile is read again by the chat page, a Conversation's details panel and the Agents list, and "All agents" reads it without a full load. `agent-about.test.mjs` guards the one list read and the unread state. |
