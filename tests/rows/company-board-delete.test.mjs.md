file: `company-board-delete.test.mjs`
promise: An Administrator's or a Manager's delete of Tasks for good on the Company's Engine's own board, through the Engine handle on the wire fake shaped as the pinned Engine answers it (spec #2118, #2161):
promise, one `DELETE /tasks/{id}` for each Task on the board the call names, the Task and its comments, Runs and links gone and the Tasks that waited for it promoted, one Activity log row for each with its title as it was (through the Role-checked database function, which also forgets gtmworks's row beside the Task);
promise, a Task of an Agent hidden from the reader, an archived one, one gone meanwhile and a request of no shape are left and nothing is asked of the Engine for them;
promise, an Engine that stops answering is asked once and the Tasks after it are left, the ones deleted keeping their rows;
promise, a log row the database does not take is reported as unlogged with the Task still deleted;
promise, the Engine's 404 `task <id> not found` reads as missing.
promise, each log row names the Agent the Task was given to, and an Engine answer lost after the delete is settled by asking the Engine for the Task itself: gone (404) is logged once, still held (archived meanwhile, or refused) is left and not logged (#2528).
promise, each log row is the server's own write, with the person it names, and a session's call to the log is refused (#3357).
runtime: 4 s
also guarded by: kanban-delete.spec.ts
decision: new (#2161)
decision, extended (#2528)
decision, extended (#3357)
