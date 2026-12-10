file: `conversation-branch.spec.ts`
promise: From a reply in the person's own private Conversation on the Engine's socket (#1491)
promise, ⋯ holds "Branch into a new Conversation"; its confirm says what the new Conversation starts with, Branch has the keyboard first and Escape makes nothing; Branch opens the new Conversation at once with its note, its messages up to that reply and the line naming the original, as the person's own row with the same Agent on a session of its own, in their list; a message sent there is the branch's alone; another Member's branch is refused; the original keeps all its messages, nothing of the branch, and the quiet line under the reply it came from, which opens the branch; a branch whose row was lost and then adopted under another id (#1694) answers the same press with the adopted Conversation.
runtime: 90 s
also guarded by: conversation-turns-react-branch-import.test.mjs and engine-chat-socket.test.mjs (session.branch without a browser)
also guarded by; conversation-branch-adoption.test.mjs and supabase/tests/conversation_branch.sql (the adoption and the row's rules)
decision: new (#1491)
decision, adoption (#1694)

## Cases

| `conversation-branch.spec.ts` "a reply branches into a new Conversation of the person's own that ends at it, and the original stays as it was" | stays | New (#1491): the menu, the confirm and its Escape, the branch with its note and line, its row, its own message, another Member refused, and the original with its quiet line and the way to the branch. |
| `conversation-branch.spec.ts` "a branch whose row was lost is adopted, and the same press opens the adopted Conversation" | stays | New (#1694): the route's branch row is lost, the worker's row write adopts the Engine's session under another id, and the same branch id asked again answers that adopted id with one row for the session. |
