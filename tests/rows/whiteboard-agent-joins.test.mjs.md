file: `whiteboard-agent-joins.test.mjs`
promise: An Agent joins a node to a Task (#5425, ADR 0092) by its id or its address as it adds or edits the node, and one press takes the join back while the Task stays; a Task that is not there, one closed to the person being answered, a node joined already and what is no node are each refused with a reason and nothing changed; and a press, a branch and an Agent make one Task of one node whoever is first, with another key once a person unjoined it.
runtime: 1 s
also guarded by: whiteboards-came-back.spec.ts (the page and the database), whiteboard-tasks.test.mjs (a branch made into Tasks), docs/engine-probes/whiteboards.md (the pinned Engine's own kanban_create)
decision: new (#5425)
