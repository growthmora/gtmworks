file: `plan-board-live-votes.test.mjs`
promise: The board's live socket (`addons/plan-board/live.mjs`) with two people on one board (#3074), the Add-on running with a store held in the test: with Voting's Hide votes on, a vote's change, given and taken back, names its voter to that voter alone and tells the other a vote was cast with no person, Agent or id of theirs; with Hide votes off both read who voted; both of a person's hellos, the board's and /live's, say the Add-on's version.
runtime: 0.3 s
also guarded by: plan-board-card-actions.spec.ts (the same through the gate, with the real database and the Activity, history and share reads)
decision: new (#3074)
