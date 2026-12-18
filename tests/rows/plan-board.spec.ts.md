file: `plan-board.spec.ts`
promise: The Plan board Add-on inside gtmworks's frame behind its gate (#1366, spec #1365, ADR 0045)
promise, with the Add-on running beside each lane's app (scripts/web.sh) and on for the seeded Company (#1367): a Member opens /c/<slug>/plan and sees, with a board of the Company's with three lists in the Add-on's tables (#1368)
promise, the Add-on's page in gtmworks's Shell and top bar, signed in as they are and told their role on the board, a Company Viewer held to Observer (#1370)
promise; the address follows its pages through back, forward, reload and a shared link (a signed-out one goes through sign-in and back)
promise; keyboard focus reaches its page and a key there opens its shortcuts, at desktop and phone size; a Member of another Company, a signed-out person (on a board that is not public) and a request straight to the Add-on that skips the gate (with or without forged gate headers) get the missing page on a page, an API route and a socket; a board's socket opens for a board of the person's Company alone (#1369)
promise; both its sockets, /live and a board's, close within five seconds of the person's Role changing, their membership ending or their session ending, and nothing reopens them (the page asks who the person is and, told the missing page or another Role, stays closed)
promise; in Arabic the frame and the page read right to left.
runtime: 30 s
also guarded by: plan-board-addon.test.mjs (the Add-on alone)
also guarded by, web-upgrades.test.mjs
also guarded by, the install proof's proxy area (scripts/check-install-plan-board.mjs)
decision: new (#1366)
decision, extended (#1369, #1370)

## Cases
| `plan-board.spec.ts` "a Member opens the Plan board inside gtmworks's frame, signed in as they are, and the address follows its pages" | stays | The frame, the gate and the Add-on are three programs joined by the real web server and the browser's own history: only the whole app shows the address follow the page inside. |
| `plan-board.spec.ts` "keyboard focus reaches the Add-on's page and a key pressed there reaches it, at desktop size" | stays | Focus crossing from gtmworks's page into the Add-on's frame is the browser's: only a real browser shows it. |
| `plan-board.spec.ts` "keyboard focus reaches the Add-on's page and a key pressed there reaches it, at phone size" | stays | Focus crossing from gtmworks's page into the Add-on's frame is the browser's: only a real browser shows it. |
| `plan-board.spec.ts` "a Member of another Company, a signed-out person and a request that skips the gate each get the missing page, on a page, an API route and a socket" | stays | The gate reads the person's membership from the real database on each request and socket, and the Add-on runs as its own process. |
| `plan-board.spec.ts` "an open socket closes within five seconds of the person's Role changing, and the page opens none again" | stays | The line of spec #1365 against a change written straight into the database: only the web server's recheck and the page's own socket show it. |
| `plan-board.spec.ts` "an open socket closes within five seconds of the person's membership ending, and no new one opens" | stays | As above, for the membership ending. |
| `plan-board.spec.ts` "an open socket closes within five seconds of the person's session ending, and no new one opens" | stays | Signing out ends the session at the sign-in service while the token is still unexpired: only the real sign-in service refuses it. |
| `plan-board.spec.ts` "the frame and the Add-on's page read left to right in English, on the dark page (ADR 0070)" | stays | The direction of both pages and the order of the lists are the browser's layout. Since #3700 one English, dark test (ADR 0070). |
