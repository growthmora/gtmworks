file: `asked-build.test.mjs`
promise: A build's Permission request (#5027) is read from the words the plugin gives it: its act, repository, number, title and link; anything that begins as one is answered as one, and drawn as one only when the Engine says a plugin asked it.
promise: It is allowed once, by an Administrator only; every other request keeps its choices.
runtime: 0.1 s
also guarded by: plugin-builds.test.mjs (the plugin's words read by it), asked-build.spec.ts (the presses)
decision: new (#5027)
