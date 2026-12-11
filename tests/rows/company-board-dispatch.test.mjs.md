file: `company-board-dispatch.test.mjs`
promise: "Nudge dispatcher" on the wire fake (spec #2118, #2156): its route asks for a Member who may write (Administrator, Manager and Contributor pass; a Viewer and a person who is no Member are refused, and no other method is open)
promise, it asks the Engine's management listener for exactly one dispatcher tick with the Engine's key and answers only that it asked, naming no Task, profile, address or key, and it says why it could not: a Company that is no Company, no Engine, an Engine that does not answer.
runtime: 0.3 s
also guarded by: kanban-face.spec.ts (the Viewer's refusal over HTTP)
also guarded by, route-permissions.test.mjs
decision: new (#2156)
