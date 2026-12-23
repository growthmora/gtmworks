file: `components/board-tile-age.test.tsx`
promise: How long ago a Kanban Task was made is counted on while its board stays open and nothing on it changes (#4216)
promise, one tile under the test's own clock: seconds, then minutes, then hours, with no read of the board and no timer left once no tile is drawn.
runtime: 1 s
also guarded by: kanban-face.spec.ts (a tile's age as the Engine gave it)
decision: new (#4216)
