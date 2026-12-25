file: `plugin-visits.test.mjs`
promise: Each campaign's visits and started checkouts are read whole from Google Analytics or not shown (#5160).
promise: Visits are sessions, one with two begin_checkout events counts once, those with no campaign id are kept apart and none is left out (#5160).
promise: Every page is read, and a report with rows withheld is unread (#5160).
promise: A property with no begin_checkout event says so (#5160).
promise: The only property is used unasked, and of several none is read until one is picked (#5160).
promise: Days cut in another time zone are said (#5160).
promise: Only two read tools are called, and two Companies never share a choice (#5160).
runtime: 0.4 s
also guarded by: numbers-table.test.mjs (the join by id), numbers-campaigns.test.mjs (who may ask), docs/engine-probes/app-read/run.sh (on the pinned Engine)
decision: new (#5160)
