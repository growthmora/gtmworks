file: `components/screen-typing.test.tsx`
promise: What a phone's keyboard does in the Screen's hidden field becomes key presses in the order made: keys pressed, a word composed letter by letter with what is taken back sent as Backspaces, a code or a paste that comes whole, any script, and a deletion or a new line named with no key press; the field is empty after each (#4709).
runtime: 2 s
also guarded by: agent-screen.spec.ts (the keys reach the Screen)
decision: new (#4709)
