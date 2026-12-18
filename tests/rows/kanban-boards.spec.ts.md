file: `kanban-boards.spec.ts`
promise: Several boards on the Kanban board (spec #2118, #2162)
promise, over the fake Engine: a Member's switcher lists the Engine's boards with their names and Task counts, choosing one draws its Tasks and the choice survives a reload with the tool row naming the board, every board read carries the chosen slug, and the Engine's `/boards/{slug}/switch` is never called; an Administrator makes, renames, exports, imports and deletes a board from the switcher, an address the Engine already holds is refused with its own words and writes no Activity row, the delete asks once and says what goes with it and is not offered on the default board, the downloaded archive is the engine's own, and each act is in the Activity log under their name; a Manager makes a board, a Contributor and a Viewer read the list with no act and the server refuses make and export from both; a board deleted elsewhere falls back to the default board on the next load without the dialog opened; the switcher reads in Egyptian Arabic and the page reads right to left.
runtime: 22 s
also guarded by: company-boards.test.mjs (the Engine's routes and the log)
also guarded by, route-permissions.test.mjs (each Role)
decision: new (#2162)

## Cases

| `kanban-boards.spec.ts` "a Member switches boards in their own browser, and every board read carries the chosen slug" | stays | Added with #2162. The switcher, the choice kept across a reload, the chosen board's Tasks drawn, and the Engine's own requests carry `board=launch` with no `/switch`: only the whole app over the wire fake shows them. |
| `kanban-boards.spec.ts` "an Administrator makes, renames, exports, imports and deletes a board, each in the Activity log under their name" | stays | Added with #2162. The acts through gtmworks's routes on the fake Engine, the exported archive read back as the import, and the Activity log rows read from the real database: the seam is the browser and the Engine. |
| `kanban-boards.spec.ts` "a Manager makes a board; a Contributor and a Viewer read the list and are refused by the server" | stays | Added with #2162. The controls shown to a Manager and absent to the other Roles, and the route's 403 from each: both the screen and the server's own check. |
| `kanban-boards.spec.ts` "a board deleted elsewhere is replaced by the default board on the next load, without opening the switcher" | stays | Added with #2162. The list read on the page's own draw replaces a choice the Engine no longer holds, before any dialog is opened: only the whole app over the wire fake shows the load itself. |
| `kanban-boards.spec.ts` "the switcher reads in Egyptian Arabic, right to left" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
