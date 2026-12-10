file: `budget-regression.test.mjs`
promise: When the navigation budgets fail on main, the budget-regression issue names each failed budget with its block, file and line, the commit and the run; a report with no failed budget says the run failed around the tests, and a run that wrote no report, or an unreadable one, still opens it; when no budget failed it quotes the last lines of the job's output without their colours, or says to read the run when none was kept; the budgets job keeps its output with pipefail and a green run on main closes the open issue.
promise: (#224, #805, #1223; was visual-regression.test.mjs, #257)
runtime: 0.1 s
also guarded by: —
decision: new
