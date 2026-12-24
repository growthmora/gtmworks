file: `flaky-repeat.test.mjs`
promise: A pull request that closes an issue labelled `flaky` repeats that issue's tests 50 times with no retry before it can merge (#2545).
promise; the closing keywords are read as GitHub reads them: close, fix and resolve in their three forms, a colon, a link, one reference per keyword; none in a code block, a code span or a comment, none for another repository.
promise; an issue not labelled `flaky`, or a pull request's number, repeats nothing.
promise; the issue's title and every line of its `## Also records` list (CRLF too, once each) become a file filter and an exact-title `--grep` with regex characters escaped; a test whose own title ends in `(#n)` is found, a list line is matched with and without its merge marker.
promise; a title GitHub cut at 256 characters matches by its leading part, and a title that names no spec file is reported and not repeated.
promise; every event of a pull request, an edit included, reads what its body closes, and the queue, main and a manual run read no issue.
promise; an edit alone repeats only the tests no run on the same head answers for (#4674): a passed repeat starts none and the edit is green with the rest of the code result; one still running starts none and its result is taken; a closing line added later and a cancelled repeat are repeated; a failed repeat keeps every later edit red.
promise; an edit that lands before the code run registered its `flaky-repeat` job waits for it, bounded, then repeats the tests itself; check runs that cannot be read fail the plan (#4674).
promise; the plan, with a stand-in `gh`: reads each closed issue once, writes `flaky-repeat` and the tests, and fails when an issue cannot be read.
promise; the run, with a stand-in `npx`: repeats each test 50 times with `--retries=0`, says how many repeats ran and failed, exits 1 on one failed repeat, and only warns for a test that no longer exists.
promise; a cut title that moved to a list line with its merge marker is still matched by its leading part, and a title no test has lists nothing without failing the listing, so the run only warns (#2600).
promise; an exact title and a cut title of the same text are both repeated (#2638).
runtime: 0.7 s
also guarded by: `ci-verdict.test.mjs` for the job, its condition and `check`'s reading of it
decision: new (#2545)
decision, extended (#2600)
decision, extended (#2638)
decision, extended (#4674)
