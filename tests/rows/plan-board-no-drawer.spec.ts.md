file: `plan-board-no-drawer.spec.ts`
promise: In the browser, a board is drawn with no Drawer, Planner or foot bar and no word of either; Move offers the board's form with no Drawer tab; a comment shows its writer's photo from gtmworks's photo route, and the initial alone once they have none (#3420).
promise, The board's avatar menu leads to gtmworks's Settings › Your account, and every old address of the Drawer, the Planner, the Inbox, the split screen and the Personal Settings pages leads to the board's Home or to Settings' profile or account (#3420).
promise, Create board with AI asked from several tabs at once is one act waiting, the person's own lock holding where the Drawer's row did (#3420).
runtime: 1 min
also guarded by: plan-board-addon.test.mjs (each old address's 303 for a Member and a Guest)
also guarded by, plan-board-drawer-gone.spec.ts (the migration's rows)
decision: new (#3420)

## Cases
| `plan-board-no-drawer.spec.ts` "a board has no Drawer, Planner or foot bar, Move has no Drawer tab, and a comment shows its writer's photo (#3420)" | stays | The board drawn in the browser through the gate, and a photo read from gtmworks's own route, are the browser's. |
| `plan-board-no-drawer.spec.ts` "the avatar menu leads to gtmworks's Settings, and every old Drawer, Planner and Personal Settings address leads Home or to Settings (#3420)" | stays | The menu's link opens gtmworks's Settings outside the frame, and each redirect is followed by the browser through the gate. |
| `plan-board-no-drawer.spec.ts` "Create board with AI asked from several tabs at once waits as one act, with no Drawer to hold them (#3420)" | stays | The requests race through the gate into the Add-on's own transactions, which a node test with a stub store cannot. |
