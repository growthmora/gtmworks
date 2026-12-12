file: `flaky-move.test.mjs`
promise: The open flaky issues of before the ledger move to it once (#2902): with a stand-in `gh`, each open `flaky` issue no `ready-for-agent`, `ready-for-human` or `priority:*` label holds has the recordings its comments hold from the last 14 days written to the ledger, then closes as not planned with one comment naming the ledger; one whose test is then due moves to `ready-for-agent`; a held or closed issue is left alone; a second run changes nothing, and a run stopped after the ledger was written writes no recording twice and comments once when run again; a recording is keyed by its run and test as the recorder keys it, so a run both met counts once; a moved issue reopens once its test is due; the workflow runs when it lands on `main` and on demand, one at a time, writing issues only.
runtime: 1 s
also guarded by: `flaky-record.test.mjs` for the rules a moved issue is then held to
decision: new (#2902)
