file: `sign-in-before-hydration.spec.ts`
promise: Sign in pressed before the page hydrates (#2814) sends nothing: with the page's scripts held, Sign in is disabled, a click on it or Enter in the password field fires no submission, puts neither the email nor the password in any address and keeps both fields, and Sign in is pressable once the scripts arrive; a script's own form.submit() before then posts the form, so the password is in no address either.
runtime: —
also guarded by: tests/sign-in.ts (the shared helper waits for the form's handler before pressing, #2438, and signs in for every spec)
decision: new (#2814)

## Cases

| `sign-in-before-hydration.spec.ts` "Sign in pressed before the page hydrates keeps the password out of the address and keeps what was typed" | stays | Sign-in in a real browser (#2814): only a page whose scripts are held can press the server-drawn form before React gives it its handler. |
| `sign-in-before-hydration.spec.ts` "a form submitted by a script before the page hydrates puts the password in no address" | stays | Sign-in in a real browser (#2814): the browser's own submission of the server-drawn form, before React hydrates it, is a POST the server answers by drawing the page again. |
