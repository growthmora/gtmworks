file: `plan-board-files.test.mjs`
promise: The Plan board's files in the install's storage (#1375)
promise, against a fake storage: a file is stored in its Company's folder under a new id with the server's key, no overwrite, its size and a plain media type (any other type kept as bytes)
promise; a file past 10 MiB is refused before anything is stored, and one the storage refuses or cannot take is no file; a file is read and deleted only in its Company's folder and by ids alone; a file sent is listed only once its body is read whole, then stored under that id, nothing is stored when it cannot be listed, one too large is never listed, and a write the storage refused stays listed; a file the Add-on refused is deleted at once and taken off the list, and stays listed when the storage refuses the delete; the worker deletes the files it takes off the list in each Company's folder, leaves the ones not yet due, keeps the row of a delete the storage refuses for its next pass, and one Company that fails holds up no other; an upload the worker took while the gate was held up after listing it is listed again once written (the check after the write finds it taken)
promise, outlives the pass that took it, and is deleted by the next; an upload the Add-on answered with a 5xx after its commit is kept through the worker's passes, one not committed is deleted by the worker once due, a 4xx refusal is deleted at once and a success left to its row; a type past the column's 191 letters is kept as bytes.
promise: An image is kept as the image its bytes are whatever its sender called it, and a file that only says it is one as bytes (#1719)
promise; the worker writes each file waiting, a copy made by the storage from its source and bytes carried with their type, writes none whose row was deleted meanwhile, lets go of one whose source is gone, tries a failed write again on its next pass, and writes before it deletes, a failed write holding up no delete.
runtime: 0.1 s
also guarded by: plan-board-attachments.spec.ts (the real storage through the gate)
also guarded by, supabase/tests/plan_board_file_drops.sql (the list's functions and who reaches it)
decision: new (#1375)
decision, extended (#1719)
