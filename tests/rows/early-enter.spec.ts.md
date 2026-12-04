| `early-enter.spec.ts` | An Enter pressed in the Message box before its code has loaded (#1417, lib/early-enter), with the page's scripts held back: a plain Enter adds no line and sends the message once the code is there, once, and the box is empty; words typed after it stay in the box as the next message's start, and the next Enter sends them; Shift+Enter stays a new line and sends nothing; an Enter on an empty box sends nothing afterwards. | — | main-agent-makes-agent.spec.ts and conversation-send.spec.ts (a press after the code has loaded) | new (#1417) |

## Cases

| `early-enter.spec.ts` "an Enter pressed before the code has loaded sends the message once it is there, with no line end, and the box is empty" | stays | New (#1417): a new chat's first message, typed and sent with Enter while the scripts are held, reaches the Engine once as typed and is answered. |
| `early-enter.spec.ts` "words typed after an early Enter stay in the box as the next message's start" | stays | New (#1417): in an open Conversation the early message is sent and the words after it stay; the next Enter is the code's and sends them. |
| `early-enter.spec.ts` "Shift+Enter before the code has loaded is a new line, and nothing is sent" | stays | New (#1417): the line is kept and no Run starts. |
| `early-enter.spec.ts` "an Enter on an empty box before the code has loaded sends nothing afterwards" | stays | New (#1417): no Run starts and the box stays empty. |
