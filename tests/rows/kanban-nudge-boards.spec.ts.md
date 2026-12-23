file: `kanban-nudge-boards.spec.ts`
promise: Start ready tasks on the board the Member chose (spec #2118, #3103; #2156 with #2162)
promise, over the fake Engine: with one ready Task with an Agent on each of three boards, each press of Start ready tasks sends one POST /dispatch carrying the board chosen at that moment, in any order and on a second visit, and only that board's Task starts, the default board's included when it is the one chosen; an answer held until after a switch to another board keeps the new choice and what it draws, starts only the pressed board's Task and asks for no second tick; another Member's choice is their own; the Engine's `/boards/{slug}/switch` is never called; a slug the Engine would not read is refused before the Engine hears of it, a board it does not have, or that was deleted after the Member chose it, is its 404 `boardGone`, told on the page in its own words, apart from the guard's `boardNotFound` for a Company the person is no Member of, with no Task started anywhere, and a Viewer is refused.
runtime: 80 s
also guarded by: company-board-dispatch.test.mjs (the tick's board, invalid and missing boards, against the fake Engine)
also guarded by, route-permissions.test.mjs (each Role)
decision: new (#3103)

## Cases

| `kanban-nudge-boards.spec.ts` "each press dispatches the board chosen at that moment, and only its Task starts" | stays | Added with #3103. The board chosen in the browser reaches the Engine's own dispatch request through gtmworks's route, and the Tasks the tick started are read from the fake Engine: only the whole app over the wire fake shows the request's target. |
| `kanban-nudge-boards.spec.ts` "a late answer after a switch keeps the new choice and its board, and asks for no second tick" | stays | Added with #3103. The press's request held in the browser while the Member switches: the board sent is the one pressed on, and the page's choice and drawing after the late answer are the browser's own. |
| `kanban-nudge-boards.spec.ts` "another Member's choice is their own: each press dispatches the presser's board" | stays | Added with #3103. Two browsers, each with its own choice, and each press's Engine request: only two signed-in browsers show the choices are apart. |
| `kanban-nudge-boards.spec.ts` "a board the Engine would not read, or no longer has, dispatches nothing and says so; a Viewer is refused" | stays | Added with #3103. A board deleted elsewhere after it was chosen, pressed in the page and told in its own words; the route's 400, 404 and 403 with the Engine's requests and Task states read from the fake: the server's own refusals over the wire. |
