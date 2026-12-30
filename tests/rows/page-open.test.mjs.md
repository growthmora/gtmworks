file: `page-open.test.mjs`
promise: An open page's one socket to its own build (#4495): counted until the page closes, left alone by a takeover, ended when the page stops answering, and opened by a signed-in person's page alone.
runtime: 0.3 s
also guarded by: install proof by hand (`pages-switch`)
decision: new (#4495)
