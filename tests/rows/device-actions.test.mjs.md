file: `device-actions.test.mjs`
promise: `POST /api/actions/<name>` answers the server actions on its list and no other (#5783): each is refused to a Role below its line in `actionPermissions`, to a person of another Company and to another site; a name not on the list, one left to its own screen included, is "not found", and so is any name asked by the files of another build; one that takes a form gets its pairs as the form.
runtime: 0.7 s
also guarded by: server-drawn.test.mjs (every other exported action is on a list that only shrinks), route-permissions.test.mjs (every action has its line), device-app.spec.ts (an action sent from the Device app)
decision: new (#5783)
decision, extended (#5794): that every other exported action is on a list is held by server-drawn.test.mjs
