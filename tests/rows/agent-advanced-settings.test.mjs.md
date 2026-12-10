file: `agent-advanced-settings.test.mjs`
promise: An Agent's Advanced settings (#1211): every setting the Engine's description names is drawn from it and the profile's values, grouped in the Engine's category order (the named ones, then the rest alphabetically)
promise, with its description, value and choices; a made-up setting only the description names is drawn, and the module names none; the write path's own rule leaves the refused families out, counted for the one line, and none of their values leaves the server; a key the managed configuration holds is held with its reason from lib/agent-toolsets.mjs; a list or a group is marked as one gtmworks cannot edit yet; a search keeps the settings whose key or description holds the words; the read goes through the Engine driver on the Agent's own profile and writes nothing; and the tab's words are in both catalogues.
runtime: 0.2 s
also guarded by: agent-toolsets.test.mjs (the managed file's keys are the ones the module describes)
also guarded by; engine-settings.test.mjs (the write path's refused families)
also guarded by; agent-advanced-settings.spec.ts (the tab on the app)
also guarded by; docs/engine-probes/settings-schema.md (what the pinned Engine's description gives)
decision: new
