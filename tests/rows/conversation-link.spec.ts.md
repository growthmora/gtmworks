file: `conversation-link.spec.ts`
promise: With the test Company's switch on, a person drags one of their own Conversations (with another Agent) from the list onto a private Conversation's box (#1505): the layer says "Drop to link this conversation" and names it, the row is faded while dragged, the box holds it as a "Conversation · linked" tile whose preview says what linking does and opens it; sent, the Engine is given Hermes Desktop's `@session:<profile>/<id>` line at the message's head and the Agent's reply uses what was said there, and after a reload the sent message's chip opens the linked Conversation; a row's ⋯ menu "Link in the message" links it once, says so, and the unsent message keeps it over a reload; another person's Conversation is refused with nothing sent.
runtime: 40 s
also guarded by: conversation-links.test.mjs (the server's check)
also guarded by, components/linked-chat-row.test.tsx (the row follows the link store on every draw, #2827)
also guarded by, conversation-turns-attachments.test.mjs (the line at the head of the Turn)
decision: new (#1505)
decision, extended (#2466)

## Cases

| `conversation-link.spec.ts` ""Link a conversation" in the + menu lists the person's own Conversations and the Team chats, and links a Team chat as its Bot Chat" | stays | New (#3706, CRITIQUE Fix 1): the + menu's picker lists the person's own Conversations and the Team chats, a Team chat goes to the Engine as its Bot Chat's `@session:` line, and a Team chat named for an Agent the Company does not have is refused (an existing Agent hidden from the person is `tests/conversation-links.test.mjs`'s case). |
| `conversation-link.spec.ts` "a Conversation dragged from the list onto the box is linked, and the Agent's reply uses what was said there" | stays | New (#1505): the dragged row of a Conversation with Juno lights "Drop to link this conversation" with its title and is faded; dropped, it is a "Conversation · linked" tile whose preview says what linking does and opens Juno's Conversation; the Agent with Mira replies with what was said in Juno's Conversation; the row heads with `@session:<Juno's profile>/<its session>`; after a reload its chip opens Juno's Conversation. |
| `conversation-link.spec.ts` "a row's menu links it in the message, and is off on the open Conversation's own row" | stays | New (#1505): "Link in the message" on a row's ⋯ menu puts its tile in the box and the keyboard back in it, and says "“…” is linked in your message."; the same row again adds nothing and says it is already linked; after a reload the unsent message holds it again. |
| `conversation-link.spec.ts` "only the person's own Conversations can be linked: another person's is refused and nothing is sent" | stays | New (#1505): a send naming another Member's Conversation is answered 403 `conversationLinkRefused`, and the Conversation gets no session. |
