file: `design-compare.test.mjs`
promise: The design comparison tool never writes to a database.
promise: Its fixture, and a loading screen's own setup file, go to the run's own local database through the workflow, in one transaction that refuses any database but the seeded one first.
promise: The loading screens are captured on both sides: built, their page opened while the setup file has slowed its one waiting table (#172).
promise: Before it captures, the tool checks the reference against its `SHA256SUMS` and stops on a changed, missing or unlisted file or a malformed line and writes no image (#271; the test makes its own copy and points the tool at it with `GTMWORKS_DESIGN_REFERENCE`: no CI test reads the reference).
promise: A press on Lead's or the search button that the page was not ready for is made again until its panel shows, never on an open dock; a panel that never shows still fails (#5601).
runtime: 0.6 s
also guarded by: —
decision: keep
decision, extended (#172)
