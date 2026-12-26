file: `components/full-board.test.tsx`
promise: A Kanban board that keeps a year's finished Tasks shows each column's first ones, more than a screen holds, and then holds them all; a Task out of sight keeps its place and is laid out only once it is scrolled to, reached by the keyboard or found by the board's search (#5319).
promise: The Task a carried one would land above stays drawn whole, so its line shows (#5319).
promise: A press a tile takes itself, made in the moment it is scrolled into sight, opens its Task (#5319).
runtime: 2 s
also guarded by: kanban-look.spec.ts (the board's look), kanban-face.spec.ts (a Task's tile)
decision: new (#5319)
