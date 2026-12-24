file: `full-suite-tickets.test.mjs`
promise: Each failure of `Full suite after merge` opens a `priority:p0`, `ready-for-agent` ticket by itself (#2800, decision 0175): one per browser test that failed every attempt (or per group of tests sharing a spec file and first error line, each test an acceptance line, #3848), never one that passed on its retry (flaky-record's), and one per failing or timed-out job whose failure names no failing test, never for `check`, the ticket job, the flaky record, the image cache or the budgets (which keep their own issue)
promise; past ten failing tests in one run, one ticket per failing job lists them, so one fault opens no wall of tickets; each ticket names the test's file and line, its first error line, the commit and the run, carries an acceptance list and the Hermes charter, and a later failure comments on the open ticket found by its title or its "## Also records" list
promise; and the workflow is named exactly `Full suite after merge`, runs on a push to `main`, nightly and by hand, never for a pull request or the queue, calls CI with `full`, is never cancelled mid-run, and files its tickets only when the suite failed on `main` (a run by hand on another branch files none), after reading every page of the open p0 issues.
promise; a run whose commit is behind the fix that closed the newest ticket closed as completed for its failure's title (the commit the close names, or the one that referenced it in the minute before) comments on that closed ticket and opens none (#3033)
promise; the filing is the script's own, over a stand-in `gh` and REST alone, and a new ticket opens labelled `bug`, `priority:p0` and `ready-for-agent`, as the budget-regression issue opens with a category and a state (#2927);
promise; only a test's ticket is held back by a closed one, and only when `main` holds the fix (compare `ahead` or `identical`) read from a last close as completed (#2927);
promise; every page of the closed list and of the events is read, a history past the page cap holding nothing back, and a comment on the closed ticket that fails opens the ticket (#2927).
promise; a failing test whose file an open findings ticket names, whole, in an unticked line or that line's brief comments there with the run's evidence and opens no ticket; a ticked line, a closed ticket, another file's name, a ticket with no `area:` label, comments that cannot be read and a comment that fails each leave it its ticket, and a fault in several files goes only where one line names them all (#4592).
runtime: 0.5 s
also guarded by: `ci-draft.test.mjs` (which jobs the whole suite starts)
decision: new (#2800)
decision, extended (#3033)
decision, extended (#2927)
decision, extended (#4592)
