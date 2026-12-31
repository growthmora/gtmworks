file: `drawn-now.spec.ts`
promise: A page the server drew before midnight hydrates with no error on a browser already past it, a year later too, and then says its days and ages by the browser's clock: a message's time, the Activity log's day heading and a question's age in the Inbox (#5690).
runtime: 1 min
also guarded by: —
decision: new (#5690)

## Cases
| `drawn-now.spec.ts` "a message sent today hydrates with no error on a browser already past midnight, then says its day" | stays | Only a browser hydrating a page the server drew can report React #418. |
| `drawn-now.spec.ts` "the Activity log and a question left in the Inbox hydrate the same way, their day and their age moving on after" | stays | As above, on a heading and a count of days the server draws. |
