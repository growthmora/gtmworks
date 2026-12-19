file: `pair-handoff-report.test.mjs`
promise: The pair proof's report is made from its evidence alone (`scripts/pair-handoff-report.mjs`, #3652): trigger to save per journey counts the writes saved once, times them from their trigger to their saved row and to their answer, and counts the refused ones apart; every write is listed with its attempts and rows; each journey's usable-content timings come from the run's own phases with the median gap between sends and the most requests in flight; evidence from before #3652 says it holds no timed write; the rerun posted on #3652 (`docs/measurements/pair-handoff-rerun/evidence-31ec5ff.json`) is judged again to its report's verdict, every fixture caught, and the report ends with the tables its evidence draws.
runtime: 0.1 s
also guarded by: `./ci.sh install pair-handoff`
decision: new
