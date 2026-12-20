file: `components/agent-strip.test.tsx`
promise: The Agent strip (#3796, #3809) runs 48px down the frame's end edge under the top bar on a computer, as the approved layout's: a face per Agent the reader sees, named with its state, opening that Agent's Team chat and current on it, and New agent for an Owner only; a phone has no strip.
runtime: —
also guarded by: app.spec.ts (the shell's face, Inter) and the design compare of #3807 (the strip's place and size against the prototype)
decision: new (#3809)
