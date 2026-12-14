file: `wired.ts`
promise: browser helper: every act a test takes (a locator's, a page's, a frame's, the keyboard's and the mouse's) waits until the control it acts on is wired, by the page's own `data-wired` and React's mark on the element, so a press is never lost on a server-drawn control and no spec asks for it (#3226, was `hydrated.ts`, #1418); `expect(locator).toBeWired()` for a spec whose subject is the wiring
runtime: —
also guarded by: acts-wait-until-wired.spec.ts, hydrated.test.mjs
decision: helper
decision, new (#1418)
decision, extended (#3226)
