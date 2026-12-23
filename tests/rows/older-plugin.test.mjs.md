file: `older-plugin.test.mjs`
promise: What the app does with an Engine that still runs the plugin of an earlier release (#4491, `lib/engine/older-plugin.mjs`), over the wire fake: each act that needs a route of the plugin, asked through the Engine handle, answers `older` when that route is lacking and the loaded revision is another release's, asks the Engine to change nothing before that, stays a fault when the plugin is this release's own, and works again once the Engine is updated.
promise: Every route of the plugin's source is one of those acts, or the file says why it has no line of its own.
promise: A part of a request an earlier plugin does not know (FastAPI's own 422) is `older` too, never a bad request.
promise: A path an earlier plugin does not list in its one call of many reads costs its own reads alone; the rest are still answered in one call.
runtime: 7 s
also guarded by: `scripts/plugin-before.mjs` in CI's `plugin-before` job (the real plugin of the build before, on the pinned Engine); hermes-session-list.test.mjs (the list's own fallback)
decision: new (#4491)
