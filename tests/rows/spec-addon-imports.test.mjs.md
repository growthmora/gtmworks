file: `spec-addon-imports.test.mjs`
promise: No browser spec statically imports the Plan board's `contract.mjs` or an Add-on module whose imports reach it (Playwright would compile it to CommonJS and a later spec's native import of the Add-on's store breaks); the refusal names the native `await import(pathToFileURL(resolve('addons/plan-board/…')).href)` form, and modules that do not reach it (`messages.mjs`, `shortcuts.mjs`) stay a static import (#3538).
runtime: 0.3 s
also guarded by: plan-board-email.spec.ts, plan-board-member-agents.spec.ts (the native imports themselves)
decision: new (#3538)
