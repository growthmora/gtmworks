file: `company-board-dispatch.test.mjs`
promise: "Start ready tasks" on the wire fake (spec #2118, #2156): its route asks for a Member who may write (Administrator, Manager and Contributor pass; a Viewer and a person who is no Member are refused, and no other method is open)
promise, it asks the Engine's management listener for exactly one dispatcher tick with the Engine's key and answers only that it asked, naming no Task, profile, address or key, and it says why it could not: a Company that is no Company, no Engine, an Engine that does not answer.
promise, #3103: the tick is the board named: on three boards with a ready Task each, each nudge sends `?board=` of its board and starts only that board's Task, in any order and on a second visit, the default board's when it is named; a slug the Engine would not read is invalid before the Engine is asked, and a board it does not have, never made or archived, is `missing` with no tick anywhere.
runtime: 0.3 s
also guarded by: kanban-face.spec.ts (the Viewer's refusal over HTTP)
also guarded by, route-permissions.test.mjs
also guarded by, kanban-nudge-boards.spec.ts (#3103: the chosen board from the page to the Engine)
decision: new (#2156)
decision, extended (#3103)
