file: `screen-agents-skills-library.test.mjs`
promise: What the Agents, an Agent's page, Skills and the Library are each drawn from is one read, which `GET /api/screens/agents`, `agent`, `skills` and `library` answer (#5787): each Role its own screen; a signed-out reader sent to sign in with the way back, a removed Member sent where they are told so, a person of another Company "not found"; a read that failed is 503.
promise: An address that names no Agent the reader sees, or no tab, is "not found"; an Agent's page answers only what its open tab shows, and a log line says no more of its row than the page draws (#5787).
promise: Skills answers the switches and Add a skill for whoever may use them, and says when the Engine could not be asked; the Library asks the Engine nothing (#5787).
promise: Every value of each read is one JSON carries unchanged (#5787).
runtime: 0.6 s
also guarded by: agents-place.spec.ts, agent-details.spec.ts, skills.spec.ts and library.spec.ts (the pages drawn from the reads), route-permissions.test.mjs (a screen's route answers through lib/screen-read.ts)
decision: new (#5787)
