file: `kanban-orchestration.spec.ts`
promise: The board’s orchestration settings for an Administrator (spec #2118, #2163): the dialog opened from the board’s tools shows the Engine’s orchestrator Agent, default Agent, the two switches and the Agents’ descriptions the orchestrator reads, every Agent choice by name and face and never a profile; each change is saved as it is made, a description is written by hand and by the Engine's own describer, and every change is in the Activity log under the Administrator's name and hidden from a Manager; a Manager, a Contributor and a Viewer are offered no settings and the server refuses every write, and a person who is no Member finds no route; the screen reads right to left in Arabic.
promise: A change made while the screen's read after the last one is on its way is kept, and a describe whose answer was lost leaves the description field showing the Engine's new text with Save off (#2474).
promise: A change whose save and whose read after it both fail is drawn as not confirmed, the switch mixed and saying it cannot be trusted, until a read succeeds (#2984).
runtime: 25 s
also guarded by: company-orchestration.test.mjs (the routes and the Engine’s answers)
also guarded by, route-permissions.test.mjs (the routes’ Role)
decision: new (#2163)
decision, extended (#2474)
decision, extended (#2984)

## Cases

| `kanban-orchestration.spec.ts` "an Administrator opens the settings and every choice is a Company Agent by name and face, never a profile" | stays | Added with #2163. Only the whole app draws the settings from the Engine’s roster: the Agent faces, the resolved Agent, the two switches, the descriptions, and no profile or key in the answer. |
| `kanban-orchestration.spec.ts` "each change is saved as it is made, and the description is written by hand and by the Engine's own describer" | stays | Added with #2163. Each knob’s own field reaches the Engine, and the description is the Agent’s About, replaced by the Engine’s describer only when asked to overwrite. |
| `kanban-orchestration.spec.ts` "every change is in the Activity log under the Administrator's name, and only an Administrator reads it" | stays | Added with #2163. The row's actor and its words on the page, and a Manager’s log that does not hold the owner-only rows. |
| `kanban-orchestration.spec.ts` "a Manager, a Contributor and a Viewer are offered no settings, and the server refuses every write before the Engine" | stays | Added with #2163. The screen’s gate and the server’s: no button for a Role below Administrator, three 403s with no Engine write, and a 404 for a person who is no Member. |
| `kanban-orchestration.spec.ts` "the settings read right to left in Arabic" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `kanban-orchestration.spec.ts` "a change whose save and whose read after it both fail is drawn as not confirmed until the settings are read again" | stays | Added with #2984. The two refused requests through the page's own network, the mixed switch and its description, and the Engine's value once Read again succeeds, with no write reaching the Engine. |
