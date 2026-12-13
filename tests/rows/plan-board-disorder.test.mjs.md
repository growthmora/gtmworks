file: `plan-board-disorder.test.mjs`
promise: The Plan board Add-on's disorderly test mode (`addons/plan-board/disorder.mjs`, #3082) is off unless `PLAN_BOARD_DISORDER` holds a seed; a seed draws the same delays every time, none past the most; an answer of the API is held whole, a page never; a page's write has that page, and no other, read its board again, and a write that names no page (a test's own request) reads nothing again; the count of each kind starts again with each spec file the lane's seed marker names, so one file run alone draws the delays it drew in the run
runtime: 0.1 s
also guarded by: `disorder.test.mjs` (the nightly run of it)
decision: new (#3082)
