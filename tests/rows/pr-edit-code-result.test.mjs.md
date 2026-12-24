file: `pr-edit-code-result.test.mjs`
promise: A title or body edited alone runs no suite, so its `check` green rests on the commit's code result and never hides it: the edit's own job reads the commit's check runs (`filter=all`, with `checks: read`)
promise, leaves out its own run, skips the suite jobs an edit run skipped, and passes only when every judged job's newest remaining result is completed and successful — the integration matrix's legs, the repeated specs stage and the install proof's areas one by one — so a failed or cancelled suite fails the edit and is named, and a skipped edit result never hides an older red while a newer green re-run wins; a result still running is waited for, bounded (`EDIT_WAIT_SECONDS`, inside the job's limit)
promise, because GitHub judges the newest check suite on the commit and the edit's is the newest (#2443): the edit that raced its own code run reads the check runs again and passes on that run's finished green, a failed suite fails at once, and a wait that runs out fails naming the result still running, while a bound that is not a number judges at once; the command's own exit status is proved through the real process with a `gh` stub (green 0, failed/cancelled/running 1, named)
promise; the code run's own title/body failure is no evidence (that is what an edit re-reads)
promise, and the jobs `check` does not judge (`supabase-images`, `flaky-record`, `install-measure`, `budgets`, the dispatcher's `review`, other workflows) are not read; the wait runs in a job of its own on an edit alone, before the verdict, and the required `check` reads that job's answer and keeps its short ceiling.
promise, and a commit whose code run has registered no judged job yet is waited for the same bounded way: the empty read, then a running suite, then green passes, and only an empty commit when the bound runs out fails with the "no finished code result" line (#2567)
promise: (#2407, #2443)
promise; the flaky repeat (#2545) is not one of the judged jobs, so an older failed or running repeat of a test the body no longer closes vetoes no edit; the tests the edit left to the head's runs (`FLAKY_ON_HEAD`, #4674) are judged by the newest repeat that names them.
promise: a cancelled run is no code result while another run tested the head (#2866): a cancelled edit run beside a push run still running waits for the push run and passes on its green with no red read in between, a cancelled run's green hides no red, an edit's run (told by its `edit-code-result` job) is never the code result, finished or cancelled, a failure beside a cancelled job in its run stays red, a re-run of a cancelled job makes its run whole, and a head whose only runs were cancelled is waited for like an empty commit and fails at the bound with "cancelled, rerun the code"
runtime: 0.2 s
also guarded by: —
decision: new (#2407)
decision, extended (#2443)
decision, extended (#2567)
decision, extended (#2600)
decision, extended (#2866)
decision, extended (#4674)
