file: `issue-state.test.mjs`
promise: An issue opened with none of the five states gets `needs-triage`, read from its labels as they are now; one opened with a state, or a `flaky` one, is read once and left as it is (#2903).
promise: A failed read or write is a warning and turns the job red, as nothing else would give the issue its state, and the workflow runs the script on `issues: opened` with `issues: write` (#2903).
promise: A findings ticket (its body carries `scripts/finding.mjs`'s mark, the same text as its `TICKET`) opened with no state is read once and left, never labelled `needs-triage`: its filer gives it its state (#3179).
promise: Only one opened by the repository's owner or a workflow's bot is left so: an issue anyone else, a member or a collaborator included, opens with the mark still gets `needs-triage` (#3188).
runtime: 0.1 s
also guarded by: —
decision: new (#2903)
decision, extended (#3179)
