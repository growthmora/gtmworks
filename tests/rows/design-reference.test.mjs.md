file: `design-reference.test.mjs`
promise: The product never serves the design reference: no file under `public/` holds or names it, `next.config.mjs` does not name it and has no rewrite or redirect, no app route has its name, and the runtime image does not copy it.
promise: Its checksums moved into the comparison tool, which checks them before each capture (#271).
runtime: 0.1 s
also guarded by: design-reference.spec.ts
also guarded by, design-compare.test.mjs (the checksums)
decision: keep
decision; checksums moved (#271)
