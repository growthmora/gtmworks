file: `sign-in-before-hydration.spec.ts`
promise: Sign in pressed before the page hydrates (#2814) sends nothing: with the page's scripts held, a click on Sign in or Enter in the password field fires no submission, puts neither the email nor the password in any address and keeps both fields; once the scripts arrive, the same fields sign in.
runtime: —
also guarded by: tests/sign-in.ts (the shared helper waits for the form's handler before pressing, #2438)
decision: new (#2814)

## Cases

| `sign-in-before-hydration.spec.ts` "Sign in pressed before the page hydrates keeps the password out of the address and keeps what was typed" | stays | Hydration in a real browser (#2814): only a page whose scripts are held can press the server-drawn form before React gives it its handler. |
