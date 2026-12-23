file: `plan-board-reminders.spec.ts`
promise: A Plan card's reminder comes before its due date, whatever was set before it and however its person is told (#4192)
promise, through the gate and its database: a reminder set nearer to the due date than one that came already comes too, once, and one set further away does not come again; and a person emailed about once an hour is sent a reminder whose due date is nearer than the hour at once, with what else is waiting, while one of a later due date waits for the hour.
runtime: 25 s
also guarded by: plan-board-board.spec.ts (a reminder comes once for each due date), plan-board-email.spec.ts (how often a person is emailed, and of what)
decision: new (#4192)

## Cases
| `plan-board-reminders.spec.ts` "a reminder set nearer to the due date than one that came already comes too, and one set further away does not come again (#4192)" | stays | New (#4192): what was sent already is a row of the database, and the worker's own round is what sends it. |
| `plan-board-reminders.spec.ts` "a person emailed about once an hour is sent a reminder before its due date, with what else is waiting (#4192)" | stays | New (#4192): the hour is counted by the database's own query from the last email, and the message is read where the gate sends it. |
| `plan-board-reminders.spec.ts` "a closed board and a card template remind no one (#4252)" | stays | New (#4252): the worker's own round over the real database, with an open board's card reminded at the same time as its measure. |
| `plan-board-reminders.spec.ts` "an email says a card is due soon only while it is (#4252)" | stays | New (#4252): the card is changed through the gate after its reminder came, and the emails due are read by the database's own query. |
