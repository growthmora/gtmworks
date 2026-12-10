file: `early-enter.spec.ts`
promise: An Enter pressed in the Message box before its code has loaded (#1417, lib/early-enter)
promise, with the page's scripts held back: a plain Enter adds no line and sends the message once the code is there, once, and the box is empty; words typed after it stay in the box as the next message's start, and the next Enter sends them, in a new chat in the box of the Conversation it opens; a send whose answer was lost goes back alone with its send key, and the words after it wait until it is sent; one too large to send stays in the box and says why (components/message-box.test.tsx, as the browser cannot lay out a 10 MB line in time)
promise; Shift+Enter stays a new line and sends nothing; an Enter on an empty box sends nothing afterwards; in both, the next Enter is the only send.
runtime: —
also guarded by: main-agent-makes-agent.spec.ts and conversation-send.spec.ts (a press after the code has loaded)
decision: new (#1417)

## Cases

| `early-enter.spec.ts` "an Enter pressed before the code has loaded sends the message once it is there, with no line end, and the box is empty" | stays | New (#1417): a new chat's first message, typed and sent with Enter while the scripts are held, reaches the Engine once as typed and is answered. |
| `early-enter.spec.ts` "in a new chat, words typed after an early Enter are in the box of the Conversation it opens" | stays | New (#1417, from review): the new chat's send moves the page, and the words after the Enter are handed to the Conversation's box. |
| `early-enter.spec.ts` "words typed after an early Enter stay in the box as the next message's start" | stays | New (#1417): in an open Conversation the early message is sent and the words after it stay; the next Enter is the code's and sends them. |
| `early-enter.spec.ts` "an early message whose answer was lost goes back alone with its send key: Try again makes no second Turn, and the words after it come back once it is sent" | stays | Changed (#1511); was "an early message whose answer was lost goes back alone with its send key: Try again makes no second Run, and the words after it come back once it is sent". New (#1417, from review): the Engine started the Turn but the browser was told it failed; the box holds the message alone with its key, Try again is answered with that Turn, and the words after it return once it is sent. |
| `early-enter.spec.ts` "Shift+Enter before the code has loaded is a new line, and nothing is sent" | stays | New (#1417): the line is kept, and the next Enter's send is the only Turn (#1511). |
| `early-enter.spec.ts` "an Enter on an empty box before the code has loaded sends nothing afterwards" | stays | New (#1417): the box stays empty, and the next message's send is the only Turn (#1511). |
