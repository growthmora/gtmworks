file: `plugin-settings.test.mjs`
promise: #1134 (spec #1124): the settings the main Agent's plugin may write are the ones gtmworks's settings screens write, and the plugin's own `settings.json` is that one list, written from `lib/agent-settings.mjs` by `scripts/plugin-settings.mjs`: the model, the Fallback model, the thinking effort (the Engine's own levels)
promise, the learning mode (the two approvals the screen writes) and the instructions.
promise: Proved red by removing one entry from the shipped file and running it, which failed on the missing key.
runtime: 0.1 s
also guarded by: —
decision: new
