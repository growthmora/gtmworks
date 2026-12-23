file: `components/plan-frame-person.test.tsx`
promise: A Guest's Plan board, which has no Shell around it, names the Guest on each write sent through its frame while it is open, so one sent after another person signed in on the browser is refused; a public board's visitor names nobody.
runtime: 0.2 s
also guarded by: drawn-for.test.mjs (which writes are refused), drawn-for.spec.ts (the browser)
decision: new
