file: `company-card-review.test.mjs`
promise: A review on a Card through the Engine handle on the wire fake's management listener (spec #831, #839): a Card its Agent handed in waits on a review with the Agent's summary and name; a person's pass completes it with that summary and a line naming them, read back as done with the summary alone, the passed symbol, and an Activity row and a Run naming the person; a person's return needs a reason, writes it as a comment under their name, moves the Card back to its Agent with one tick, whose next Run is given the reason, and the Card says who sent it back and why; a reviewing Agent the Engine started is stopped first, so the pass or the return is the person's; a reviewing Agent's own return and pass name that Agent, and a line it writes in a person's words names no person; a Card the Company's own Agent (the seeded Lead) hands in with `kanban_request_review` walks to Pass (#1823)
promise; a Card that waits on no review is neither passed nor sent back, a Card done without one shows no review, and a Card of an Agent hidden from the person is missing, with nothing written; a return whose reason was saved but whose Card could no longer go back says so and keeps the comment under the person's name (#2138).
runtime: 0.5 s
also guarded by: kanban-card-review.spec.ts (the Card window on the page)
also guarded by, route-permissions.test.mjs (the route's Role)
decision: new (#839)
decision, extended (#2138)
