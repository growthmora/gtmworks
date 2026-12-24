file: `company-board.test.mjs`
promise: The board a Member reads is the Company's Engine's own Kanban board, read through the Engine handle on the wire fake's management listener (spec #831, #834): a Card in each Engine status is in its column with its title, its Agent (by the profile it was given) and its symbol (working now, a question, a review, stopped after failures, waiting for another Card)
promise, an archived Card is on no column, and the answer names no profile, address or key; the board is read once with the Engine's key and nothing is written, every Kanban call naming the chosen board (`board=default`, #2162)
promise; the board names no Member as a Task's Assignee and reads no publishing date (#2155)
promise; a Card of an Agent hidden from the reader is left out, one given to a profile no Agent of the Company runs shows no Agent; each Card says whom it waits on, the person who made it or every Administrator and Manager for a question, and the Administrators and Managers for a review, never for a Task moving by itself, and whether that is the reader, for an Owner, a Manager, a Contributor, a Viewer and a reader the board does not know, and a Members read that fails gives no board (#841, #2155)
promise; Waiting on you lists the newest first and Done the newest finished first; an Engine that does not answer reads unreachable, one that refuses its key refused, and a Company with no Engine, or a reader the database answers nothing for, noEngine.
promise: Each Card is read under its Business line, Whole Company or a name that is not a line, from its Engine tenant and the Company's business-lines Skill, and the answer carries every line, one no Card holds too and one made since the last read, with no description and no name only hidden Cards hold; a Company with no lines, made or not, reads no line on any Card (#1158).
promise: The Agents a reader sees are read once by profile, with the test of a Company profile whose Agent is hidden from them, which the board, the archived list and the Card window share (#905).
promise: Each Task carries what the Engine's own face shows (#2156): its priority, children done of all, links, warnings, "Needs an Agent", the border its age earns it and its description.
promise: The week read carries when the Engine stopped each stopped Task (its latest blocked/gave_up/crashed event or Run end, never its warning) and the Tasks finished this week that a person has since archived, live and archived membership from one Engine answer, and a read that does not show the week pays for neither (#3339).
promise: A board whose Tasks' texts come to more than any other Engine answer may hold is read whole, and so are its archived Tasks and the ids the drift check reads.
runtime: 0.3 s
also guarded by: kanban-face.spec.ts (the face and toolbar)
also guarded by, kanban-board.spec.ts (the board on the page, Roles, two Companies, the last good read)
also guarded by, board-columns.test.mjs (the columns and symbols)
decision: new (#834)
decision, extended (#3339)
