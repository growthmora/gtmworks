file: `plugin-connections-hook.test.mjs`
promise: Hermes's own connections tool under the plugin's hooks, on a real profile folder with stand-ins for the Engine's modules (#4561, ADR 0083): a call that names Apps becomes their box, whatever action and spelling it was written with; no call reaches the Nous portal, whoever asks (#1361); an unknown App, a call that names none, a run nobody reads and a hook that fails open no box.
promise: An App's place in the profile stands only until its card is open; the card is approved once the profile has the App on, signed in, and its server answers, and nobody is asked before the press; an unpressed card leaves nothing behind.
promise: The card's answer tells the Agent to carry on, or what still waits.
runtime: 3 s
also guarded by: docs/engine-probes/app-box/probe.mjs (the same on the pinned Engine)
decision: new (#1361, #4561)
