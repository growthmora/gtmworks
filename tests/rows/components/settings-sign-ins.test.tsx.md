file: `components/settings-sign-ins.test.tsx`
promise: Settings › Saved sign-ins (#5403): nothing saved, an Engine that does not answer and a vault that cannot be opened each say what they are, and only the first offers to add; the site is shown as it will work before anything is sent; a form that lacks something says so and sends nothing; one changed meanwhile keeps what was typed and goes over the new one; an answer that never came is told as neither done nor refused.
runtime: 2 s
also guarded by: saved-sign-ins.test.mjs (the Engine's side), settings-sign-ins.spec.ts (the whole path)
decision: new (#5403)
