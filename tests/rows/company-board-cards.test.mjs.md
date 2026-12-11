file: `company-board-cards.test.mjs`
promise: A Task's Assignee reaches a Task by its id as the board shows it, on the wire fake's management listener (#912, #2155): a Task with no Agent and no row beside it, or one an Agent hidden from the reader once had, is missing for a Member below Administrator and nothing reaches the Engine or the row; beside gtmworks's row the same Member gives it to an Agent; an Administrator gives any such Task to an Agent; a Member or an Agent the reader does not see is refused.
promise: A Task made under a Business line carries the line's slug as its Engine tenant and Whole Company none; a typed name, a slug no line holds, or any slug while the Company has no lines is refused and nothing is made (#1161)
promise, and a retry with the same key answers the one Task.
promise: A Task made with every field Hermes's form asks sends them all to the Engine (a priority, skills, a workspace and path, a parent Task, triage and goal mode with its turn limit) with the form's defaults when left out, links its parent, keeps who made it, and refuses a Member, an unseen Agent, a hidden parent or a number the form cannot send before anything is made (#2157, spec #2118).
runtime: 0.3 s
also guarded by: company-board.test.mjs (the board's rule)
also guarded by, kanban-new-card.spec.ts (making and giving a Task through the page)
decision: new (#912)
decision, extended (#2155, #2157)
