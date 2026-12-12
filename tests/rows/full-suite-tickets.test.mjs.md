file: `full-suite-tickets.test.mjs`
promise: Each failure of `Full suite after merge` opens a `priority:p0`, `ready-for-agent` ticket by itself (#2800, decision 0175): one per browser test that failed every attempt, never one that passed on its retry (flaky-record's), and one per failing or timed-out job whose failure names no failing test, never for `check`, the ticket job, the flaky record, the image cache or the budgets (which keep their own issue)
promise; past ten failing tests in one run, one ticket per failing job lists them, so one fault opens no wall of tickets; each ticket names the test's file and line, its first error line, the commit and the run, carries an acceptance list and the Hermes charter, and a later failure comments on the open ticket found by its title or its "## Also records" list
promise; and the workflow is named exactly `Full suite after merge`, runs on a push to `main`, nightly and by hand, never for a pull request or the queue, calls CI with `full`, is never cancelled mid-run, and files its tickets only when the suite failed on `main` (a run by hand on another branch files none), after reading every page of the open p0 issues.
promise; a run whose commit is behind the fix that closed the newest ticket closed as completed for its failure's title (the commit the close names, or the one that referenced it in the minute before) comments on that closed ticket and opens none (#3033)
runtime: 0.4 s
also guarded by: `ci-draft.test.mjs` (which jobs the whole suite starts)
decision: new (#2800)
decision, extended (#3033)
