file: `plan-board-shape.test.mjs`
promise: The Plan board Add-on's code is a file per area (#1701): no file under `addons/plan-board/` but its migrations and its message catalogues is longer than 600 lines, so two tickets that change two areas never edit one file; the failure names each long file and its length.
runtime: 0.1 s
also guarded by: addons/plan-board/README.md (which area lives where)
decision: new (#1701)
