file: `kanban-delete.spec.ts`
promise: On the Company's Engine's own Kanban board (spec #2118, #2161), an Administrator or a Manager deletes a Task for good by carrying it onto the Trash zone, from the Task window's More menu, or from the bulk bar, each after one confirmation that names the Tasks and says their comments, files and Runs go with them and cannot be undone;
promise, Cancel asks nothing of the Engine;
promise, confirming is the Engine's delete, the Activity log keeps the person's name and the Task's title, gtmworks's row beside the Task goes with it, and a Task gone meanwhile is left and named;
promise, a Contributor and a Viewer have no Trash and no Delete and the server refuses a delete from them with the Engine asked nothing;
promise, in Egyptian Arabic it reads right to left in the Egyptian words and on a phone the bar fits.
promise, the Task window's More menu is walked with the arrow keys to its Delete (#2528).
runtime: 60 s
also guarded by: company-board-delete.test.mjs (each delete, through the handle on the wire fake)
also guarded by: route-permissions.test.mjs (the route's Role)
decision: new (#2161)
decision, extended (#2528)


## Cases

| `kanban-delete.spec.ts` "a Task carried onto the Trash zone asks once, names what goes, and is deleted for good only when confirmed" | stays | Added with #2161. The drag needs the page: the zone lights under the pointer, Cancel (focused first) asks nothing, Delete for good is one Engine delete and one Activity log row with the person's name and the title. |
| `kanban-delete.spec.ts` "the Task window's More menu deletes the Task after one confirmation, and the window closes; gtmworks's row beside the Task goes with it" | stays | Added with #2161. The window's menu item, the closed window, and the row beside the Task forgotten at once. |
| `kanban-delete.spec.ts` "the bulk bar's Delete names every chosen Task, deletes each on the Engine and logs each, and one that is gone meanwhile is left and named" | stays | Added with #2161. One confirmation across the chosen Tasks, one Engine delete and one log row each, and a Task gone since the board was read is left and named. |
| `kanban-delete.spec.ts` "a Contributor and a Viewer have no Trash and no Delete, and the server refuses a delete from them before the Engine is asked" | stays | Added with #2161. No zone and no Delete for either, and the route answers 403 with the Engine asked nothing. |
| `kanban-delete.spec.ts` "on a phone the Trash zone shows, the bulk bar fits the width, and the confirmation names what goes" | stays | Added with #2161. Arabic words and right to left, and the bar inside 390px with no sideways scroll. Since #3700 one English, dark test (ADR 0070). |
