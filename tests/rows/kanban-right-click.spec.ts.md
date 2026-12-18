file: `kanban-right-click.spec.ts`
promise: On the Kanban board a right-click on a Task opens, at the pointer and inside the window, the acts of its Task window that the person may do, off where the window's are off (#2535, ADR 0053).
promise: An act chosen from it is the Task window's own (the Engine's move with the person's name on the Task's Activity log, Complete asking for its summary, Archive with its Undo, Specify under the person's name), and a second right-click moves the menu so one is open at a time (#2535).
promise: Delete is an Administrator's or a Manager's alone, marked dangerous, and asks with the dialog the Task window's More menu asks with; a Contributor is not offered it (#2535).
promise: A Viewer, Shift held and an empty spot keep the browser's menu, and the Task's own box takes the Task's menu (#2535).
promise: On a Task that is chosen the menu holds the bulk bar's acts, each one bulk call for the whole choice with the same Activity log line; on one that is not, its own, and the choice stays (#2535).
promise: Shift+F10 and the menu key open it on a focused Task with the arrows, Home, End and Tab as in ⋯, and in Egyptian Arabic it reads right to left and ends at the pointer (#2535).
promise: At a phone's size a long press on a Task opens no menu and the same finger still carries the Task into a column (#2535).
runtime: 2 min
also guarded by: kanban-bulk.spec.ts (the bar's own acts)
also guarded by; kanban-task-window.spec.ts (the window's own acts)
decision: new (#2535)

## Cases

| `kanban-right-click.spec.ts` "a right-click on a Task opens the Task window's acts at the pointer, off where the window's are off" | stays | New (#2535): for a Task in Ready, Triage, running and blocked the menu's items and which are off equal the Task window's action row, it sits at the pointer inside the window named for the Task with the focus on its first item, Escape gives the focus back to the Task, Triage adds Specify and Decompose first, and a second right-click moves it. |
| `kanban-right-click.spec.ts` "an act chosen from the menu does what it does from the Task window, with the same line on the Activity log" | stays | New (#2535): Block writes "Status changed to blocked by" the person with an Undo, an act that is off does nothing, Complete asks for its summary and keeps it as the result with the person's name on the Task, Archive and its Undo, and Specify under the person's name. |
| `kanban-right-click.spec.ts` "Delete is an Administrator's or a Manager's alone, marked dangerous, and asks as it does from the Task window" | stays | New (#2535): a Manager's menu ends with "Delete the task" marked dangerous, its confirmation is the one the Task window's More menu asks with, Cancel deletes nothing, confirming is the Engine's delete with its Activity log line, and a Contributor has no Delete. |
| `kanban-right-click.spec.ts` "a Viewer gets the browser's menu on a Task, and a focused Task answers the menu key with nothing" | stays | New (#2535): the page takes the contextmenu event over for a Viewer on no Task, and Shift+F10 on a Viewer's focused Task opens nothing. |
| `kanban-right-click.spec.ts` "for a Member who may write the browser's menu stays with Shift held and on an empty spot, and the Task's box takes the Task's menu" | stays | New (#2535): with Shift held and on the board's margin the page takes nothing over, and a right-click on a Task's own box opens the Task's menu. |
| `kanban-right-click.spec.ts` "on a Task that is chosen the menu holds the bulk bar's acts, on one that is not its own, and the choice stays" | stays | New (#2535): the chosen Tasks' menu equals the bar's buttons and adds the priority and Agent fields, a Task that is not chosen has its own menu and the choice is kept, → Todo is one bulk call with a line on each Task and one Undo, and Complete asks once for the whole choice. |
| `kanban-right-click.spec.ts` "a Manager's menu on a chosen Task holds Delete, which asks once for the whole choice" | stays | New (#2535): "Delete" on the bar's menu is dangerous, names every chosen Task in one confirmation and Cancel deletes none. |
| `kanban-right-click.spec.ts` "Shift+F10 and the menu key open the menu on a focused Task, with the arrows, Home, End and Tab as in ⋯" | stays | New (#2535): both keys open it with the focus on the first item, the arrows wrap, Escape gives the Task its focus, Tab closes it, and Enter on an item does its act. |
| `kanban-right-click.spec.ts` "in Arabic the menu is laid out right to left, ends at the pointer and holds the window's acts in Arabic" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `kanban-right-click.spec.ts` "on a phone › a long press on a Task opens no menu and drag and drop still carries it" | stays | New (#2535): a finger resting past half a second opens nothing, and the same finger moved into Ready moves the Task on the Engine. |
