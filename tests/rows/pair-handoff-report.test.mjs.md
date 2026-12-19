file: `pair-handoff-report.test.mjs`
promise: The pair proof's report is made from its evidence alone (`scripts/pair-handoff-report.mjs`, #3652): trigger to save per journey counts the writes saved once, times them from their trigger to their saved row and to their answer, and counts the refused ones apart; every write is listed with its attempts and rows; each journey's usable-content timings come from the run's own phases with the median gap between sends and the most requests in flight; evidence from before #3652 says it holds no timed write; the rerun posted on #3652 (`docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json`) keeps its eight failures when judged again, every one of its 80 fixtures caught, and what it predates (the baseline gate, a fault during the commit landing once it took effect) is reported missing or not certified, never passed.
runtime: 0.1 s
also guarded by: `./ci.sh install pair-handoff`
decision: new
