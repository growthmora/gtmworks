file: `uuid.test.mjs`
promise: The one uuid rule (#1297): `isUuid` takes a uuid in either case and refuses a near miss and any value that is not a string, even one that reads as a uuid; `lib/uuid.mjs` imports nothing, so the browser may load it; and no file under `lib/`, `app/` or `components/` writes the regular expression again.
runtime: 0.1 s
also guarded by: —
decision: new (#1297)
