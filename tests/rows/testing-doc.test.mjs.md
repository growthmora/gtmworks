file: `testing-doc.test.mjs`
promise: docs/testing.md keeps one row per file under tests/ (#69)
promise, and one decision per case of the `functional` project in "The browser suite, case by case", the cases as Playwright itself lists them (`--list`, no browser): every listed case has its own "stays" row (a `${...}` row stands for its template's cases)
promise, a moved or removed case is gone from its file, and a file Playwright refuses (two cases with one title) is reported with Playwright's error (#218)
promise; it has the section on setting a test aside (#336)
promise; its list is held whole above spawnSync's default, so a megabyte of cases is read rather than cut (#2162).
runtime: —
also guarded by: —
decision: keep
decision, extended
