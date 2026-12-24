file: `inter-parts.test.mjs`
promise: Inter's two files of each style hold every character of the whole face between them, each named by its own `unicode-range` alone, and every interface string is drawn with the small one (#4510).
runtime: 1 s
also guarded by: agent-look.spec.ts (the italic part), app.spec.ts (every face that draws text has loaded)
decision: new (#4510)
