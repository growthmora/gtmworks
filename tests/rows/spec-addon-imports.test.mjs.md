file: `spec-addon-imports.test.mjs`
promise: Under the real `playwright.config.ts`, a spec reads the Plan board's store natively after other specs of the run have imported the Add-on's modules, by themselves (`contract.mjs`) or through the app's `lib` (`folded.mjs`): Playwright never compiles the Add-on's modules to CommonJS (#3538, #5340).
runtime: 1.5 s
also guarded by: plan-board-reminders.spec.ts, plan-board-erase.spec.ts, plan-board-email.spec.ts, addons.spec.ts (the native imports themselves)
decision: new (#3538)
decision, rewritten (#5340): the static-import rule it read from the checkout missed a chain through `lib`, and the config now removes the fault for every module
