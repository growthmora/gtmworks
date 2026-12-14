file: `kanban-archive.spec.ts`
promise: A Card on the Company's Engine's own Kanban board is archived from its window's More menu with the Engine's archived status (spec #831, #842): with the keyboard it leaves the board and its column's count, the window stays on it archived and read only, and Undo puts it back in its column; a Card an Agent works on asks once, naming the Run, Cancel archives nothing and "Archive and stop" stops the Run, which the Card's Runs tab reads as stopped, and Restore from the archived list puts it back in Planned, stopped with its Agent, where the Engine's own tick never starts it, with no Run started and no tick asked; a Card that waited for an archived Card no longer waits, and waits again after Undo; a Viewer reads the archived list and an archived Card with no control to archive or restore, and the server refuses both from them.
promise: A Task archived and restored from its window writes one Activity row a Task under the person's name, with its title as it was, read from the Company's log (#3339).
runtime: 25 s
also guarded by: company-board-archive.test.mjs (the same through the handle)
also guarded by; route-permissions.test.mjs (the route's Role)
also guarded by; engine-routes.test.mjs (the Engine's delete never asked across the browser suite)
decision: new (#842)
decision, extended (#3339)

## Cases

| `kanban-archive.spec.ts` "a Contributor archives a Card from its window's More menu with the keyboard: it leaves the board and its count, and Undo puts it back" | stays | Added with #842. The More menu with the keyboard, the window staying on the archived Card, the column's count and Undo back to the same column, through the server and the fake Engine. |
| `kanban-archive.spec.ts` "a Card an Agent works on asks once; Cancel archives nothing, "Archive and stop" stops its Run, and Restore from the list starts nothing" | stays | Added with #842. The one confirmation naming the Run, the Run stopped on the Engine and read as stopped in the window, and a restore that asks the dispatcher for nothing and leaves the Card stopped (#842). |
| `kanban-archive.spec.ts` "a Card that waited for an archived Card no longer waits, and waits again after Undo" | stays | Added with #842. The waiting symbol leaves the other Card once its parent is archived and comes back with Undo, as the Engine re-gates it. |
| `kanban-archive.spec.ts` "a Viewer reads the archived list and an archived Card with no control to archive or restore, and the server refuses them both" | stays | Added with #842. A Viewer's page has no Task box or bulk bar, no Done control, no More menu and no Restore, and the route refuses their archive and restore with nothing changed on the Engine; someone of no Company finds no list. |
