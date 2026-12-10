file: `frame-ancestors.test.mjs`
promise: No other site frames gtmworks or the Plan board Add-on (#1954): gtmworks's web server's refusal (lib/frame-ancestors.mjs) and the Add-on's own copy (addons/plan-board/frame-ancestors.mjs)
promise, the same code below their heads, each add `Content-Security-Policy: frame-ancestors 'self'` and `X-Frame-Options: SAMEORIGIN` to a response however its head is written (headers set first, given to writeHead as an object, with a reason or an undefined one, as a flat list with two cookies or replacing a value set before, or written implicitly by the body)
promise; a route's own policy (an attachment's sandbox) is kept with the refusal as a second policy beside it; and nothing a route or an answer passed on writes opens a frame: its own `frame-ancestors *` is enforced beside the refusal, and X-Frame-Options is SAMEORIGIN unless the route's is the stricter DENY.
runtime: 0.1 s
also guarded by: framing.spec.ts (the real web server and a browser)
also guarded by, the install proof's proxy area (scripts/check-install-proxy.mjs: the gateway's Supabase paths too)
decision: new (#1954)
