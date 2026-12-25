file: `plugin-visits.test.mjs`
promise: #5160: each campaign's visits and started checkouts are read whole from Google Analytics or not shown: visits are sessions, one with two begin_checkout events counts once, those with no campaign id are kept apart and none is left out, every page is read, a property with no such event says so, the only property is used unasked and of several none is read until one is picked, a report with rows withheld is unread, days cut in another time zone are said, only two read tools are called, and two Companies never share a choice.
runtime: 0.4 s
also guarded by: numbers-table.test.mjs (the join by id), numbers-campaigns.test.mjs (who may ask), docs/engine-probes/app-read/run.sh (on the pinned Engine)
decision: new (#5160)
