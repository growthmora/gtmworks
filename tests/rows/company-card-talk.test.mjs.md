file: `company-card-talk.test.mjs`
promise: A person talks to the work on a Card through the Engine handle on the wire fake's management listener (spec #831, #838): a comment is written on the Engine under the writer's name, read back under it by every reader, and starts nothing; a Card stopped on a question names the question, and an answer is the comment, a move to ready and one dispatcher tick, after which the Card is working and its Agent's next Run is given the answer under the person's name; Stop ends the Card's open Run (reclaim) and holds the Card stopped where no tick starts it, and Continue lets it go on, as it lets a Card stopped after two failures try again with its failures counted from nothing; an answer to a Card that asks nothing, an empty comment, a Continue on a Card that is not stopped, and any write to a Card of an Agent hidden from the writer or not on the Engine write nothing, and a Company with no Engine answers noEngine; a Card with no Agent the board would not show the writer takes no comment, answer, Stop or Continue from them, while one beside its row and an Administrator's answer are written (#912)
promise; a Card its Agent made already waiting (initial_status, no Run) asks its Agent's latest comment, or nothing, reads "madeWaiting" in its Activity where a Card stopped on a real question reads "blocked" with its Run's summary, and an answer lets it go on (#1822).
runtime: 0.5 s
also guarded by: kanban-card-talk.spec.ts (the Card window on the page)
also guarded by, company-card.test.mjs (the Card read)
also guarded by, route-permissions.test.mjs (the routes' Role)
decision: new (#838)
decision, extended (#912, #1822)
