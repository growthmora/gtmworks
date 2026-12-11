file: `settings-models-once.spec.ts`
promise: Settings → Models holds every id once at every change of the document, from its first byte: a load, a reload and a client navigation to the part, the page slowed fourfold on every other round, are watched change by change, and a second element with an id of the page that is gone a moment later is still named (#2564).
runtime: 20 s
also guarded by: settings-models-parts.spec.ts (the part's own states, one read of the page)
also guarded by: offline-browser.ts (reads the page once at a test's end, #2554)
decision: new (#2564)

## Cases

| `settings-models-once.spec.ts` "Settings → Models holds each id once at every change of its load, a reload and a client navigation included" | stays | A duplicate that comes and goes while the page streams in (#2504's `specs` run) is not there at a test's end; only a real browser watching each change of the document shows it, and only the app with a fake Engine draws the part. |
