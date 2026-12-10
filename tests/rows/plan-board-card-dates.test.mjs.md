file: `plan-board-card-dates.test.mjs`
promise: A Plan card's dates change naming the due date it was made from (#1881)
promise, the store without its database: a change made from a due date the card no longer has changes nothing and answers the card as it is now; one naming the due date the card has saves the dates with its one activity entry; a seen due date that is no instant is refused 400 dueInvalid, writing nothing; and the seen due date goes with `dates` alone, as a completion's does.
runtime: 0.1 s
also guarded by: plan-board-board.spec.ts (a card's dates saved and a repeating card's completion, through the gate and its database)
decision: new (#1881)
