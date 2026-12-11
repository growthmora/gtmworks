file: `agent-engine-name.test.mjs`
promise: An Agent's profile made on the worker path, outside Lead's make tool, has an Engine name to show from the name the person gave in the same make (#2391)
promise, so the plugin's team tools find it: gtmworks_read_team lists it under that name and gtmworks_give_apps gives it an App, where a profile with no name is an Agent Lead says does not exist.
promise: The name is written last, so a make that stops before it finishes names nothing, and a name write the Engine refuses fails the make, which the next call finishes through the profile already there.
runtime: 0.2 s
also guarded by: tests/plugin-read-team.test.mjs (the read's listing of named Agents and its refusals)
also guarded by, tests/plugin-give-apps.test.mjs (the give's lookup by name and what it copies)
decision: new
