file: `board-face.test.mjs`
promise: A Task's face (spec #2118, #2156): the amber and red borders are the pinned Engine page's own thresholds (Ready and Blocked an hour then a day, Running ten minutes then an hour from its current Run's start, Todo a week then thirty days)
promise, each exact at its threshold and at one second under it; no other column and no Task with no age is ever marked; the seconds until a border next changes (so a quiet board reads again when one is due)
promise; and a Task says how long ago it was made, its largest whole unit, in English and Egyptian Arabic.
runtime: 0.2 s
also guarded by: kanban-face.spec.ts
also guarded by, company-board.test.mjs (the Engine's age read into each Task)
decision: new (#2156)
