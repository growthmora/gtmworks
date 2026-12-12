file: `company-card-edit.test.mjs`
promise: A Card changed after it is made, on the Company's Engine through the Engine handle on the wire fake (spec #831, #837): a new title or description changes only that field on the Engine; a second person's save over a title or description changed since they read it is refused as stale and the first one's words stay; ticking a to-do changes only that line of the Engine's description as it is now, and one renamed since is not ticked; a drop into Ideas, Planned or Done asks for `triage`, `ready` (`todo` while a Card it waits for is open) and `done` (an Idea made ready first, with a line naming the person, as the Engine completes only so)
promise, In progress and Waiting on you are refused without asking the Engine, and the Engine's own refusal of a Card waiting for an open one leaves it where it was; a Card set to wait for another stays out of the dispatcher's reach until the first is done, then starts on the tick gtmworks asks for; a Card cannot wait for itself, in a loop, or for a Card of an Agent hidden from the reader, and one no longer waiting is ready; a Card of an Agent hidden from the reader is missing and nothing of it changes; the Engine's delete is never asked for; a Card with no Agent the board would not show the reader is missing for a change or to wait for, and an Administrator changes it (#912)
promise; a Card's Business line changes to another of the Company's lines or to Whole Company through gtmworks's plugin route, each change one comment `Line changed: <old> -> <new>, by <person>` and one `edited` event on the Engine, the line it has already changes nothing, a Card under a name that is not a line is moved under a line, and a typed name, a slug no line has or a Card of a hidden Agent is refused (#1162)
promise; a Task's priority and model override are the Engine's own fields, each one write and each named in the Task's comments under the person, a child link is added and removed on the Engine with its comment, Complete keeps `Moved to Done by <name>` with the typed summary appended and keeps the typed summary as the result, a status the window moves names the person in a comment while a board drop does not, and a Task of an Agent hidden from the reader is refused every one (#2158).
promise: A move to Done whose answer is lost is read back from the Engine: one the Engine holds done with this request's own line is told as made (still asking for a tick) and sent again is already there; a lost answer to another column, a Task another person completed meanwhile and a completion the Engine did not make stay a failure (#2660).
runtime: 0.3 s
also guarded by: kanban-card-edit.spec.ts (the same changes through the page and the route)
also guarded by, kanban-task-window.spec.ts (the window's fields and acts)
also guarded by, card-description.test.mjs (ticking one line)
also guarded by, board-columns.test.mjs (the status each column asks for)
decision: new (#837)
decision, extended (#912, #1162)
decision, shortened (#2155)
decision, extended (#2158)
decision, extended (#2138)
decision, extended (#2660)
