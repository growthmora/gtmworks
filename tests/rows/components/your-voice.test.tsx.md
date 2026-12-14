file: `components/your-voice.test.tsx`
promise: Your voice (#1481): with no override every choice reads as each Agent's own and none of the Company's speech options is offered; the shortcut shows as keys; each choice is saved at once with the other two and the short line says what was saved; Each Agent's own clears one; the pause is a select reached by Tab; Listen plays the chosen thinking sound, turns into Stop and says what plays, and None offers no Listen; a refused save puts the choice back and says why; in Arabic the page speaks the catalogue's words, the pause's own included; the shortcut's first key is the platform's own.
promise: No line says live voice conversations are coming (#1496).
promise: Preferences the page is drawn again with are shown, and the same ones drawn again leave a later choice as it is (#3121).
promise: A read from before the last kept save never puts older choices back, and the next save sends the kept ones; the read that brings the last save back lets a later change in (#3160).
runtime: 3 s
also guarded by: voice-preferences.test.mjs (the choices)
also guarded by; dictation.spec.ts (the page and the override on the app)
decision: new
decision, extended (#3121)
decision, extended (#3160)
