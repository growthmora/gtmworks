file: `plugin-work-faults.test.mjs`
promise: #4440: the plugin's route says what stands failed in a profile's work: an App that lost its connection apart from one starting or never signed in to, a Routine's last bad run with why, when and whether a person stopped it, and a request from outside whose Run failed, was cut off, is being made again or succeeded since; never an event, a sender's id or an error's text.
promise: #4551: each App is asked whether it is there in its own profile's home, so a sign-in the asking renews is written there.
runtime: 1 s
also guarded by: docs/engine-probes/work-faults/run.sh (the same plugin on the pinned Engine, with an App dropped and brought back), docs/engine-probes/shared-app-sign-in/run.sh `idle` (an idle App's sign-in renewed by the asking), company-work-alerts.test.mjs (the driver reads it, and what follows)
decision: new (#4440)
