file: `kanban-look.spec.ts`
promise: Kanban in the new look (#3705): an Agent's question says "Waiting on your answer" on its tile, is counted in the strip above the columns with Open and Hide, and sits directly under the task's title in the waiting colour as "Question from <Agent>".
promise: The task window is a side peek that opens full and back, and a parent counts its children's results (#3705).
promise: Each act of the task window is told with Undo, which puts the task back, and leaves one another person changed since as it is (#3705).
promise: A Viewer is offered no act and no comment box in the task window (#3705).
promise: The layout walk over the board and its states (a question's, a parent's and a failed task's window, Open full, New task, the bulk bar, the right-click menu, the board tools menu), every scroll position down and sideways, has every count 0 and no console error for each of the four roles at 1440×900 and 390×844 (#3705).
promise: The role check: a Viewer's every press, typing, right-click, mouse or finger drag, key and direct request changes nothing on the Engine or in the database, at both sizes; a Contributor is offered no Delete and is refused the Administrator's and Manager's routes; the Engine oracle is shown red first on a planted change (#3705).
runtime: 12 min
also guarded by: kanban-waiting.spec.ts (the Inbox's side)
also guarded by; layout-walk.spec.ts, role-check.spec.ts (the shell's)
decision: new (#3705)

## Cases

| `kanban-look.spec.ts` "the Engine oracle names a task a press changed, red first" | stays | New (#3705): a task moved on the Engine by hand is named by the oracle, and nothing is named when nothing changed. |
| `kanban-look.spec.ts` "an Agent's question: "Waiting on your answer" on its tile, the strip, and directly under the title in the waiting colour" | stays | New (#3705, CRITIQUE Fix 2): the question's tile, the strip's count, Open and Hide, and the callout under the title in the waiting colour. |
| `kanban-look.spec.ts` "the side peek opens full and back, and a parent shows its children's results counted" | stays | New (#3705): the 600px peek widens and comes back; Child results says 1 of 2 done with the child's result. |
| `kanban-look.spec.ts` "each act of the task window is told with Undo, which puts the task back" | stays | New (#3705): Block undone puts the task back in Ready; Undo after another change leaves it and says so. |
| `kanban-look.spec.ts` "a Viewer is offered no act and no comment box in the task window" | stays | New (#3705): no Task actions group, no text box, no Send answer, and the Read only line. |
| `kanban-look.spec.ts` "the walk, Administrator at 1440" | stays | New (#3705): the board's states for an Administrator at 1440 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Administrator at 390" | stays | New (#3705): the board's states for an Administrator at 390 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Manager at 1440" | stays | New (#3705): the board's states for a Manager at 1440 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Manager at 390" | stays | New (#3705): the board's states for a Manager at 390 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Contributor at 1440" | stays | New (#3705): the board's states for a Contributor at 1440 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Contributor at 390" | stays | New (#3705): the board's states for a Contributor at 390 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Viewer at 1440" | stays | New (#3705): the board's states a Viewer sees at 1440 wide, every count 0. |
| `kanban-look.spec.ts` "the walk, Viewer at 390" | stays | New (#3705): the board's states a Viewer sees at 390 wide, every count 0. |
| `kanban-look.spec.ts` "the role check, Viewer at 1440" | stays | New (#3705): a Viewer's presses, typing, right-clicks, mouse drag, keys and direct requests change nothing at 1440 wide. |
| `kanban-look.spec.ts` "the role check, Viewer at 390" | stays | New (#3705): a Viewer's taps, typing, finger drag, keys and direct requests change nothing at 390 wide. |
| `kanban-look.spec.ts` "the role check, a Contributor: no Delete anywhere, and the routes an Administrator or a Manager alone may use refuse them" | stays | New (#3705): no Trash, no Delete in the window, and Delete and the orchestration settings refused on the server. |
