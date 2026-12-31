file: `screen-plan-whiteboards.test.mjs`
promise: What the Plan board's place, a mention's Run, the list of Whiteboards and a Whiteboard are drawn from is one read each, which `GET /api/screens/plan`, `plan-run`, `whiteboards` and `whiteboard` answer (#5789): each Role its own screen; each redirect and each "not found" of the pages as `go` or `missing`; a read that failed is 503, the Add-on's answer about a board included.
promise: A Guest reads the Plan boards they are a guest on, and nothing else of the Company (#5789).
promise: Every value of the four reads is one JSON carries unchanged (#5789).
runtime: 1 s
also guarded by: plan-board.spec.ts, plan-board-guests.spec.ts, plan-board-agent-mentions.spec.ts, whiteboards.spec.ts (the pages drawn from the reads), route-permissions.test.mjs (a screen's route answers through lib/screen-read.ts)
decision: new (#5789)
