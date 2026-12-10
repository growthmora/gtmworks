file: `kanban-board.spec.ts`
promise: The Kanban board on the fake Engine (spec #2118, #2154): the Engine's eight columns, their order and labels read from its own `GET /workflow`, each Task in its column with its title, its Agent's face and name, and its symbol named in a tooltip and for assistive technology, an archived Task nowhere and behind "Show archived"; the columns and Tasks arrive in a request of their own, the board saying it is being read while the Engine is slow; an old `work/board` link opens `work/kanban`; a Viewer reads it (Read only) without a Task of an Agent hidden from them; a person who is not a Member finds no page and no route; a Member of two Companies sees each one's Tasks from its own Engine and never the other's; a changed workflow changes the board and a move follows its manual allow-list; with the Engine stopped after a good read the board keeps what it read and says it could not refresh, and one opened with no Engine says the board could not be read; nothing the browser is sent holds the Engine's key, its address or a profile, and the browser never asks the Engine.
runtime: 30 s
also guarded by: company-board.test.mjs (the read through the handle)
also guarded by, board-columns.test.mjs (the columns and symbols)
also guarded by, route-permissions.test.mjs (the route's Role)
decision: new (#834)

## Cases

| `kanban-board.spec.ts` "a Member sees the Engine's eight columns in its order and labels, and every Task on the Company's Engine in its column" | stays | Added with #834, the columns and names from the workflow in #2154. The columns, each Task's place, face, name and symbol as drawn, and no key, address or profile in anything the browser got: only the whole app over the wire fake shows them together. |
| `kanban-board.spec.ts` "the columns and Tasks arrive in a request of their own, after the page's first answer" | stays | Added with #834, the columns from the workflow in #2154. ADR 0030's order: the page's own HTML holds neither columns nor Tasks, and a slow Engine leaves the board standing with its reading line until the workflow and board answer. |
| `kanban-board.spec.ts` "a Viewer reads the board, and a Task of an Agent hidden from them is not on it" | stays | Added with #834. The Viewer's board on the page and on the route, and its write refused before the Engine. |
| `kanban-board.spec.ts` "a person who is not a Member of the Company finds no board, on the page and on the route" | stays | Added with #834. The missing-page answer on both, and a malformed Company refused. |
| `kanban-board.spec.ts` "a Member of two Companies sees each one's Tasks on its own board, each read from its own Engine" | stays | Added with #834. Two fake Engines, each a Company's record: Company separation is the Engine itself (ADR 0018). |
| `kanban-board.spec.ts` "with the Engine stopped after a good read, the board keeps the Tasks it last read and says it could not refresh" | stays | Added with #834. The last good read kept in the browser while the Engine is down, and the line for a page with nothing to keep. |
| `kanban-board.spec.ts` "an old work/board link opens work/kanban, keeping the Task it had open" | stays | Added with #2154. The old address redirects to the board and keeps the Task it named. |
| `kanban-board.spec.ts` "the columns, their order, their labels and the moves are the Engine's own workflow, not a table in gtmworks" | stays | Added with #2154. A changed workflow changes the board's columns and labels, and a move it does not take is refused before the Engine. |
