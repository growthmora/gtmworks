file: `kanban-task-window.spec.ts`
promise: The Task window over the fake Engine (spec #2118, #2158): a Member reads every field and section Hermes's drawer shows -- title, status, Agent, priority, the Engine's model, Business line, workspace, skills, goal mode, who made it, its description, its parents and children with each child's result, its result, attachments, comments, events, the worker log and its Runs; a Member who may write changes the priority and the model in place, makes a child wait for the Task and takes it off again; Hermes's acts -> triage, -> ready, Block, Unblock, Complete (with the summary the Engine keeps as the result) and Archive each move the Task on the Engine; a Viewer reads all of it and is offered none of the writes, and the server refuses each write before the Engine; the window reads right to left in Egyptian Arabic.
promise; Complete's note is optional, kept as the Engine's own completion summary under the person's line, and the Task's Activity names them with their note (#2984)
promise; a waited-for Task, a sub-task and a file with a long name are drawn whole, in English and in Arabic, in a rounded rectangle of at most four lines under the row's name, the mark and the × level with the first line and nothing past the column, at 1440 and at 390 with 44px targets, and a short one is a pill of one line (#5772)
runtime: 46 s
also guarded by: company-card.test.mjs (the fields read from the Engine)
also guarded by, company-card-edit.test.mjs (priority, model, child link and Complete through the handle)
also guarded by, company-card-files.test.mjs (a file removed)
also guarded by, route-permissions.test.mjs (the routes' Roles)
also guarded by, kanban-card-review.spec.ts (Pass and Send back)
decision: new (#2158)
decision, extended (#2984, #5772)

## Cases

| `kanban-task-window.spec.ts` "a Member reads every field and section Hermes's drawer shows, from the Engine" | stays | Added with #2158: the whole drawer drawn from one Engine read, the fields the Task window had lacked (priority, model, workspace, skills, goal mode, who made it, result and child results) beside the ones it had, and the worker log in its own tab. |
| `kanban-task-window.spec.ts` "a Member who may write changes the priority and the model in place, and the Engine holds them" | stays | Added with #2158: the priority's number field and the model choice fed by the Engine's own options, each one write on the Engine and a comment under the person's name. |
| `kanban-task-window.spec.ts` "a model set without a provider is selected from the Engine catalog, not shown as Default" | stays | Added with #2158: a model typed without a provider is drawn by its catalog option rather than the empty "Default" choice. |
| `kanban-task-window.spec.ts` "the Engine's acts are Hermes's for the Task's status, and each one moves it on the Engine" | stays | Added with #2158: each act disabled where Hermes disables it, and each enabled act one move on the Engine, Complete with its required summary kept as the result, Archive included. |
| `kanban-task-window.spec.ts` "a child is made to wait for the Task and taken off again from the window" | stays | Added with #2158: the child link the window adds and removes, through the Engine's own links. |
| `kanban-task-window.spec.ts` "a Viewer reads every part of the window and is refused each write on the server" | stays | Added with #2158: a Viewer's read of the window and of the Engine's models, and every write refused on the server with nothing asked of the Engine. |
| `kanban-task-window.spec.ts` "the window reads right to left in Arabic, with every new word in Egyptian Arabic" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `kanban-task-window.spec.ts` "a draft completed with the link of the post a person published reads that link in its Activity, and a note is optional" | stays | Added with #2984. The note through the window to the Engine's Run and back into the Activity, and a Complete with no note. |
| `kanban-task-window.spec.ts` "a long title in Waits for, Sub-tasks and Files is whole in a rounded rectangle the column's width, and a short one a pill of one line" | stays | Added with #5772. The three rows as drawn, measured: lines, radius, corners, marks and targets, for a Member who may write, and the pill or rectangle for a Viewer. |
