file: `plan-board-gate-files.test.mjs`
promise: The Plan board's gate answers a file the Add-on names from the Company's folder (#1375): the named file is read once when it is there; a copied attachment whose source the worker reclaimed after writing the copy is read as the file the answer asked for (#1655)
promise, and nothing else is tried when no other file was asked for or the same file is missing; the file asked for is read from the two paths that answer one, `/api/files/<id>` and `/files/<id>`, and no other.
runtime: 0.1 s
also guarded by: plan-board-attachments.spec.ts (the real storage through the gate)
decision: new (#1375, #1655)
