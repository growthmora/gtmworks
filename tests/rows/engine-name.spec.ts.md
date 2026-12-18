file: `engine-name.spec.ts`
promise: No page names the Engine, in English or Arabic, and the settings overlay shows no file path; no page and no Conversation read holds a shared space's name (#122).
runtime: 16 s
also guarded by: engine-name.test.mjs (catalogues and What's new entries only, not rendered pages)
decision: keep
decision, extended (#218, case by case above)

## Cases

| `engine-name.spec.ts` "page titles, the sidebar, Agent pages and the settings overlay never name the Engine, and the overlay shows no file path" | stays | What the server draws and returns: every listed page in both languages, read whole, and the Conversation routes' answers, with a connection and a shared space in the database. `engine-name.test.mjs` checks the catalogues and What's new entries only. Since #3700 one English, dark test (ADR 0070). |
