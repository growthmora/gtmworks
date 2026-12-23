file: `agent-details-button.spec.ts`
promise: Every chat's head has a visible details button with the panel open on a first visit, the button closing and reopening it at 1440, and the wide choice kept in a cookie across reloads and another Agent's chat with the server's first paint right, and in a chat the browser still holds from before the choice (#4171).
promise: Below 1024px the panel starts closed, opens over the chat from the button, and Escape and Close give the focus back to it; the Team chat's panel shows a Member and a Viewer no other person's private Conversations or files and a Viewer no control their Role lacks; and the chat head with the button and a long title passes the layout walk at 390, 900 and 1440 (#4171).
runtime: —
also guarded by: components/agent-details.test.tsx (the button, cookie and focus in the component)
also guarded by, components/team-chat-details.test.tsx (the Team chat's panel)
decision: new (#4171)

## Cases

| `agent-details-button.spec.ts` "at 1440 px each of the three chats opens with the panel, and the visible button closes and opens it" | stays | New (#4171): only the whole app shows the three chat routes sharing the head button and the alongside panel. |
| `agent-details-button.spec.ts` "at 1440 px the wide choice is kept across reloads and another Agent's chat, with the server's first paint right" | stays | New (#4171): the server reads the cookie and draws the aside hidden or open in its HTML, across a reload and another Agent's chat. |
| `agent-details-button.spec.ts` "at 1440 px the wide choice holds in a chat opened before it was made, reached again without a reload" | stays | New (#4171): only the whole app has the router's kept pages (`staleTimes`), where a chat drawn open before the choice came back open after it. |
| `agent-details-button.spec.ts` "at 900 px the panel starts closed, opens over the chat, and Escape and Close give the focus back to the button" | stays | New (#4171): the overlay and focus return at the tablet width. |
| `agent-details-button.spec.ts` "at 390 px the panel starts closed, opens over the chat, and Escape and Close give the focus back to the button" | stays | New (#4171): the phone overlay, its 44px target and focus return. |
| `agent-details-button.spec.ts` "the Team chat panel shows a Member and a Viewer none of another person's private Conversations or files, and a Viewer gets no control their Role lacks" | stays | New (#4171): the Team chat's panel reads with the member's own session, role and no Conversation's files. |
| `agent-details-button.spec.ts` "the chat head with the details button and a long title passes the layout walk at 390 px" | stays | New (#4171): the layout walk measures the head of all three chats with the extra button and a long title at phone width. |
| `agent-details-button.spec.ts` "the chat head with the details button and a long title passes the layout walk at 900 px" | stays | New (#4171): the layout walk measures the head of all three chats with the extra button and a long title at tablet width. |
| `agent-details-button.spec.ts` "the chat head with the details button and a long title passes the layout walk at 1440 px" | stays | New (#4171): the layout walk measures the head of all three chats with the extra button and a long title at desktop width. |
