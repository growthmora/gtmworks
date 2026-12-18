file: `pair-held-write.test.mjs`
promise: The isolated pair proof's held write reaches the candidate before its fault or says it did not (`scripts/pair-held-write.mjs`, #3694): a write's first part is seen on a connection of the candidate's own that was not open before it began and received at least that part, never on a probe's earlier or smaller one; a write whose first part went to A is dropped and sent again on a new connection, kept once one reaches the candidate, and the case recorded not arranged after its last try, which is kept so the fault still lands.
runtime: 0.1 s
also guarded by: `./ci.sh install pair-handoff`, pair-handoff-replay.test.mjs
decision: new
