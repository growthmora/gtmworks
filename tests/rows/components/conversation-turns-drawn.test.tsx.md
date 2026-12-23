file: `components/conversation-turns-drawn.test.tsx`
promise: #4308: a page of 50 landing above 500 messages draws those 50 and none of the 500, as each turn is drawn again only when its own message or its place changes.
promise: #4350: a message whose send is lost is offered Send again by the same draw that says it was not sent, and the press sends that message.
runtime: —
decision: new (#4308)
decision, extended (#4350): Send again on a turn drawn once.
