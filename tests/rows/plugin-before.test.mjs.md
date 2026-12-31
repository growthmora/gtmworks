file: `plugin-before.test.mjs`
promise: The check of the app with the plugin of the main build before a change (#4491, `scripts/plugin-before.mjs`): a step that worked and no longer does, or is gone, fails; a new step passes only when it says that it needs the newer version; the controlled example, a route the plugin lacks and the app asks with no fallback, fails.
promise: Every route of the plugin is taken by a step of the walk (`scripts/plugin-walk.mjs`), so a new route brings its step.
runtime: 2 s
also guarded by: CI's `plugin-before` job, which walks both apps on the pinned Engine and proves its own controlled example on every run
decision: new (#4491)
