file: `company-card.test.mjs`
promise: A Card a Member opens is read whole from the Company's Engine through the Engine handle on the wire fake's management listener (spec #831, #835): its title, description, column, Agent, Business line (a line, Whole Company or a name that is not a line; none for a Company with no lines, #1158)
promise, maker and, when done, its summary; from its row beside the Task (#836, #2155) the person who made it, with no Member Assignee and no publishing date; its comments in the Engine's order under their authors (an Agent's under its Agent, a person's under the name gtmworks wrote, one of an Agent hidden from the reader under no one)
promise; its events a person reads with the Agent of their Run, the worker's plumbing left out; its Runs numbered with their Agent, state and summary; the Cards it waits for and those waiting for it, one the reader may not see with no id and no title; read with the Engine's key, nothing written, and no answer naming a profile, the Engine or its key; a Card of an Agent hidden from the reader, or not on the Engine, is missing, a malformed id invalid, an Engine that does not answer unreachable and a Company with no Engine noEngine; its files (#843): a person's under the name gtmworks wrote, an image as one, and each file its Agent named by a MEDIA line in its summary or its own comments, under that Agent, with the tags out of the text a person reads (a person's comment as written)
promise, one outside the Agent's own folder listed as one that cannot be downloaded, and the Agent's files as ones that cannot be read now while the work sandbox is stopped, no path or profile sent.
promise: A Card of a removed Agent (#1099) draws it, in the Card and its Runs and comments, by the name its Look kept, and names no one without one; a Card with no Agent opens, and a linked one is named, only as the board shows it (#912): to an Administrator, or to a Member beside gtmworks's row and never once an Agent hidden from them had it, and a Card with an Agent asks no Role; a Card the Engine handed to a person after a block loop (#1971) is read as a question, and once archived and restored as stopped, its Activity one Archived and one Restored line; the Task window reads its priority, model, workspace, skills, goal mode, result and each visible child's result from the Engine, a child of an Agent hidden from the reader stays hidden, and a window read that fails marks those fields unread instead of showing made-up defaults (#2158).
promise: A Run the provider's usage limit stopped (the Engine's `rate_limited`) reads as stopped by the limit with one Activity line, the Engine's per-tick cooldown and its error line left out, and a Run whose outcome gtmworks does not know reads as ended, never as finished (#2794).
runtime: 0.3 s
also guarded by: kanban-card.spec.ts (the Card window on the page)
also guarded by, company-board.test.mjs (the board read)
also guarded by, company-card-files.test.mjs (a file added and read back)
decision: new (#835)
decision, extended (#843)
decision, extended (#912)
decision, extended (#1971)
decision, extended (#2155)
decision, extended (#2158)
decision, extended (#2794)
