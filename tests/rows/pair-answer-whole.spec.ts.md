file: `pair-answer-whole.spec.ts`
promise: The pair handoff proof counts a Server Action's answer complete only when the tab received all of it: on a local stub that answers a POST carrying `next-action`, a whole answer and a streamed one the page let go of after its first rows are complete, while a `Content-Length: 11` answer closed after 5 bytes and a streamed one cut before its end are not (#3619).
runtime: 5 s
also guarded by: check-install-pair-handoff.mjs (every Server Action the pair proof presses is judged this way)
decision: new (#3619)

## Cases

| `pair-answer-whole.spec.ts` "a Server Action answer is complete only when the tab received all of it, however the page read it" | stays | Only a real browser cuts, aborts and reports an answer as Chromium does: a Settings save lets go of its answer once it has its value, and Chromium then aborts the rest, for which Playwright's `finished()` never resolves and `body()` rejects, as for a body cut off. A node fake could not show either. |
