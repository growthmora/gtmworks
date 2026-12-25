file: `whiteboard-works.test.mjs`
promise: What a person is told of the Tasks and Plan cards the nodes of a whiteboard are joined to (#5053, ADR 0092): the status and the Agent of every Task in one read, a card's list, people and whether it is complete as the Plan board answers for that person, nothing of what they may not read, and an Engine or a Plan board that does not answer said as unread.
runtime: 0.3 s
also guarded by: whiteboards-work.spec.ts (what the node says), plan-board-whiteboards.test.mjs (the Plan board's side)
decision: new (#5053)
