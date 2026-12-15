file: `plan-board-own-settings.test.mjs`
promise: Settings › Your account reads a person's own Plan board choices (email frequency and events, colour-blind labels, shortcuts, the Agent's acts) through the gate, a Viewer's too, with none of the board's own state, and writes them with the Add-on's own PUT (#3418); a request that did not come through the gate reads nobody's. A write naming another person than the one the gate names, a tab left open after someone else signed in, is refused (409) and keeps nothing; the signed-in person's own is kept (#3462).
runtime: 0.3 s
also guarded by: your-profile.spec.ts (the Plan board part drawn in Your account)
also guarded by, plan-board-own-settings.spec.ts (the refusal said in Settings, and a change reaching the open board)
decision: new (#3418)
decision, extended (#3462)
