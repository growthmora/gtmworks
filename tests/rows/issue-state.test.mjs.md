file: `issue-state.test.mjs`
promise: An issue opened with none of the five states gets `needs-triage`, read from its labels as they are now; one opened with a state, or a `flaky` one, is read once and left as it is (#2903).
promise: A wayfinder map or ticket (a `wayfinder:` label) opened with no state is read once and left stateless, and the log says why (#5543).
promise: A failed read or write is a warning and turns the job red, as nothing else would give the issue its state, and the workflow runs the script on `issues: opened` with `issues: write` (#2903).
promise: A findings ticket (the mark `scripts/finding.mjs` writes, held equal to its `TICKET`) opened with no state is read and left to its filer, never labelled `needs-triage` (#3170); the mark without an `area:` label, which only a filer with triage access can set, still gets `needs-triage` (#3185).
runtime: 0.1 s
also guarded by: —
decision: new (#2903)
decision, extended (#3170)
decision, extended (#5543)
