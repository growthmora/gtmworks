file: `conversation-branch.spec.ts`
promise: From a reply in the person's own private Conversation on the Engine's socket (#1491)
promise, ⋯ holds "Branch into a new Conversation"; its confirm says what the new Conversation starts with, Branch has the keyboard first and Escape makes nothing; Branch opens the new Conversation at once with its note, its messages up to that reply and the line naming the original, as the person's own row with the same Agent on a session of its own, in their list; a message sent there is the branch's alone; another Member's branch is refused; the original keeps all its messages, nothing of the branch, and the quiet line under the reply it came from, which opens the branch; a branch whose row was lost and then adopted under another id (#1694) answers the same press with the adopted Conversation.
promise: A right-click on a reply opens its ⋯ menu at the pointer through the shared opener, with the ⋯ menu's items (#2534, ADR 0053); a long press at a phone's size and Shift+F10 open it too; the browser's own menu stays on selected text, on a person's message and in the box; Branch chosen from it asks as from ⋯; in Arabic it is right to left and ends at the pointer.
runtime: 3 min
also guarded by: conversation-turns-react-branch-import.test.mjs and engine-chat-socket.test.mjs (session.branch without a browser)
also guarded by; conversation-branch-adoption.test.mjs and supabase/tests/conversation_branch.sql (the adoption and the row's rules)
decision: new (#1491)
decision, adoption (#1694)
decision, extended (#2534)

## Cases

| `conversation-branch.spec.ts` "a reply branches into a new Conversation of the person's own that ends at it, and the original stays as it was" | stays | New (#1491): the menu, the confirm and its Escape, the branch with its note and line, its row, its own message, another Member refused, and the original with its quiet line and the way to the branch. |
| `conversation-branch.spec.ts` "a branch whose row was lost is adopted, and the same press opens the adopted Conversation" | stays | New (#1694): the route's branch row is lost, the worker's row write adopts the Engine's session under another id, and the same branch id asked again answers that adopted id with one row for the session. |
| `conversation-branch.spec.ts` "a right-click on a reply opens its ⋯ menu at the pointer, the browser's own menu stays on selected text, a person's message and the box, and Shift+F10 and Branch from it are the ⋯ item's own" | stays | New (#2534): the right-click menu's item equals the ⋯ menu's, sits at the pointer inside the window with the keyboard on its item, Escape gives the reply its focus back; selected text, a person's message and the box keep the browser's menu; Shift+F10 opens it from the Copy button; Branch from it asks as from ⋯. |
| `conversation-branch.spec.ts` "a right-click on a reply made in Arabic opens the same menu, right to left, ending at the pointer" | removed | #3700: the Arabic interface, right-to-left layout and light theme are gone (ADR 0070), so there is nothing of its own left to prove. |
| `conversation-branch.spec.ts` "a right-click on a link in a reply keeps the browser's own menu, and the rest of the reply still opens its menu" | stays | New (#2534, Hermes's answer on the ticket): a right-click on a link in a reply's words opens no menu and leaves the browser's, in both languages, while a click on the reply's plain words still opens it. Since #3700 one English, dark test (ADR 0070). |
| `conversation-branch.spec.ts` "on a phone › a finger that moves is a scroll and opens nothing" | stays | New (#2534): at a phone's size a finger that moves, held past half a second on the page's own clock, opens no menu on a reply. |
| `conversation-branch.spec.ts` "on a phone › a finger that rests for half a second opens the reply's menu" | stays | New (#2534): nothing is open at 0.4 s and at 0.6 s the reply's menu is open with its ⋯ item. |
| `conversation-branch.spec.ts` "on a phone › a right-click inside the ⋯ sheet opens no second menu" | stays | New (#2534): with a reply's ⋯ sheet open at a phone's size, a right-click on its Branch item keeps the one menu the sheet is. |
