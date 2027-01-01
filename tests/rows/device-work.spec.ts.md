file: `device-work.spec.ts`
promise: In the Device app, going from one of Work's and the day's screens to another (Home, Numbers, the Inbox, the Activity log, the Plan board, a Kanban board, a Whiteboard) asks the server for no page but the one that started it, and Work opens the board viewed last (#5792).
promise: As a person moves between them the rail stays the same one, the loading frame stands in the page's place until its read comes, and a read whose request was lost is asked for again with the app in place (#5792).
promise: Opened, loaded again, Back and Forward give the same address, the same place in a long list and the same open panel through both doors; so do `/`, a Company's own address and Work (#5792).
promise: A Plan card, a Task and a Whiteboard opened by a link of their own open over their board, after a sign-in on the way too (#5792).
promise: A Guest sees through the Device app what the pages show them: the boards they are on, and "Page not found" for the rest (#5792).
promise: An empty screen, a refused one, a read that failed and a phone's width of 390 px are each drawn in their place (#5792).
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of those states (#5792).
runtime: 100 s
also guarded by: each screen's own specs, which run through the Device app's door too (tests/doors.ts); device-router.test.tsx and device-leaving.test.tsx for the router's own rules
decision: new (#5792)

## Cases

| `device-work.spec.ts` "from one screen to the next, by the rail, Work's own links and the strip of tabs, no page is asked of the server" | stays | New (#5792): Counts the window's own document requests over the whole walk, which only the running app makes. |
| `device-work.spec.ts` "the rail stays as a person moves, the loading frame stands in the page's place until its read comes, and a read that was lost is asked for again" | stays | New (#5792): What company-layout.spec.ts and pages-offline.spec.ts prove of the server's own page, proved of the Device app's reads. |
| `device-work.spec.ts` "opened, loaded again, Back and Forward give the same address, place in a long list and open panel through both doors" | stays | New (#5792): The browser's history, a reload and the kept places, compared between the two doors. |
| `device-work.spec.ts` "a Plan card opened by a link of its own opens over its board, signed in on the way" | stays | New (#5792): Sign-in's way back, the frame and the Add-on's own page. |
| `device-work.spec.ts` "a Task opened by a link of its own opens over its board, signed in on the way" | stays | New (#5792): The same for a Task over its Kanban board, from the Engine. |
| `device-work.spec.ts` "a Whiteboard opened by a link of its own opens over its board, signed in on the way" | stays | New (#5792): The same for a Whiteboard, whose map draws itself. |
| `device-work.spec.ts` "gtmworks, a Company's address and Work open where they do today: the Company last in, its Chats, and the board viewed last" | stays | New (#5792): The server's redirects and the Device app's own, one after the other. |
| `device-work.spec.ts` "a Guest sees the boards they are on and nothing else of gtmworks, the same through both doors" | stays | New (#5792): Who a Guest is crosses the gate, the reads and the Add-on. |
| `device-work.spec.ts` "empty, refused, unread and at 390 px, each screen says so in its place" | stays | New (#5792): The states of a read on the drawn page, at a computer's and a phone's width. |
| `device-work.spec.ts` "a link pressed as a Task's window closes opens its page through both doors, and Back comes to the board" | stays | New (#5885): The browser's own history against Next's router and the Device app's, which a component test only stands in for. |
