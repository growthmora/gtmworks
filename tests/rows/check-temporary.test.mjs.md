file: `check-temporary.test.mjs`
promise: `./ci.sh static` fails when `ci.sh` or `.github/workflows/ci.yml` holds a line marked TEMPORARY, naming the file and line, so a proof hack never reaches `main` (#2566).
runtime: 0.3 s
also guarded by: —
decision: new (#2566)
