file: `server-drawn.test.mjs`
promise: No new screen is drawn from the server's own reads and no new server action is one the API does not answer (#5794, ADR 0115): a page that reads for itself instead of through a `ScreenRead`, and an exported action `POST /api/actions/<name>` lacks, are refused in words that name the part of `docs/agents/screen-reads.md` to follow
promise; `tests/server-drawn.json` holds today's and only shrinks: a line whose page or action moved or is gone fails, and so does one the base did not hold; the pages a link opens are named there as staying, each with its reason
runtime: 1.5 s
also guarded by: device-actions.test.mjs (what the API answers), route-permissions.test.mjs (each action's gate)
decision: new (#5794)
