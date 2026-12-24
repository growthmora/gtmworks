file: `components/project-idea.test.tsx`
promise: What a person types in a project's idea is never lost with its panel, and never replaces words somebody else saved meanwhile: closing waits for the save and keeps the panel when it fails, a refused save is said, and a save whose answer was lost is still the person's own.
runtime: 2 s
also guarded by: conversation-projects-server.test.mjs (the same refusal on the server and the Engine's file)
decision: new (#4619)
