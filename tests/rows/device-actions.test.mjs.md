file: `device-actions.test.mjs`
promise: `POST /api/actions/<name>` answers the server actions on its list and no other (#5783): each is refused to a Role below its line in `actionPermissions`, to a person of another Company and to another site; a name not on the list, one left to its own screen included, is "not found", and so is any name asked by the files of another build; every exported action is on one of the lists; one that takes a form gets its pairs as the form.
runtime: 0.7 s
also guarded by: route-permissions.test.mjs (every action has its line), device-app.spec.ts (an action sent from the Device app)
decision: new (#5783)
