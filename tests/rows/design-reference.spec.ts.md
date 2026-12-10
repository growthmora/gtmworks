file: `design-reference.spec.ts`
promise: The production build answers 404 for the design reference.
runtime: 0 s
also guarded by: design-reference.test.mjs (the files, not the route)
decision: keep (#218, case by case above)

## Cases

| `design-reference.spec.ts` "the production build answers 404 for the design reference" | stays | Only the production server shows what it answers at an address. `design-reference.test.mjs` "the product never serves the design reference" guards the known ways in (public/, a rewrite or redirect, a route of that name, the runtime image), not a route that reads files from disk. |
