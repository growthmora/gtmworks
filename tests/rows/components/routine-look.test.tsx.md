file: `components/routine-look.test.tsx`
promise: #4204: a Routine's row says what it looks at, when it last looked, that a look failed and the wake-ups it saved; "How it runs" offers what the App has, asks for what is missing, sends one choice, says why when the App is not connected or does not answer, and keeps the form when a Save did not land; and one made to start after others while the form is open saves the rest (#5424).
runtime: 2 s
also guarded by: routine-options.spec.ts (the whole path in the browser), routine-look.test.mjs
decision: new (#4204)
