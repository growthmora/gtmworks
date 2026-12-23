file: `routine-look.test.mjs`
promise: "Only when something is new" (#4204) is turned on, changed and off on the Routine's own job through gtmworks's plugin and read back with when it last looked and the wake-ups it saved; neither a script nor a command is taken by the driver, the server's check or beside a choice; a change is a Manager's, logged as `only_new`, and one that did not land says why and logs nothing; a look that woke nobody is no run in the history, the week, the last result or "running now".
runtime: 1 s
also guarded by: plugin-routine-looks.test.mjs (the look itself), routine-options.spec.ts (the form in the browser), docs/engine-probes/routine-look/run.sh (the pinned Engine)
decision: new (#4204)
