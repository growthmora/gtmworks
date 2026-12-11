file: `company-orchestration.test.mjs`
promise: The Kanban board’s orchestration on the fake Engine (spec #2118, #2163): the settings, the roster and the descriptions are read and written on the pinned Engine’s plugin routes and none of them names a profile; an Agent’s id is the Engine profile it writes; each change is one Activity row under the Administrator; the Engine’s describer writes and refuses as it does; and the app’s own routes answer an Administrator alone, refusing a Manager, a Contributor, a Viewer and a person who is no Member before the Engine is asked.
runtime: 3 s
also guarded by: company-board.test.mjs (the board’s own read)
also guarded by, route-permissions.test.mjs (the routes’ Role)
decision: new (#2163)
