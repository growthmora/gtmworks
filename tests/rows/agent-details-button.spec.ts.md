file: `agent-details-button.spec.ts`
promise: The last button of the top bar hides the Agent's details and the same press on the same point brings them back, in one place to the pixel in a private Conversation, a new chat and the Team chat with the panel open or closed, from the pointer and the keyboard; the chat's title still does it, the panel has no X beside the chat, and Home has no such button (#4548).
promise: The face of the Agent whose chat is open shows and hides its panel in the three chats, marked as the current one, with the address unchanged; any other face, and every face where no chat is open, opens its card (#4548).
promise: What the server draws is already right with no code running: the button with each chat's head, lit only where the panel is shown, in the head on a phone alone (#4548).
promise: The wide choice is kept in a cookie across reloads and another Agent's chat with the server's first paint right, and in a chat the browser still holds from before the choice (#4171).
promise: Below 1024px, in each of the three chats, the panel starts closed, opens over the chat from the button, by a press on the same point each time, or the face, and Escape, a press outside and Close give the focus back to what opened it; the Team chat's panel shows a Member and a Viewer no other person's private Conversations or files and a Viewer no control their Role lacks (#4171, #4548).
promise: The chat's head with a long title and the top bar pass the layout walk, and the bar does not overflow from 768 to 1920px beside Lead's dock, the notes and the bell, which still work (#4548).
runtime: —
also guarded by: components/details-in-the-shell.test.tsx (the button, the face and the focus in the component)
also guarded by, components/agent-details.test.tsx (the chat's title, the phone's button and the cookie)
also guarded by, components/team-chat-details.test.tsx (the Team chat's panel)
decision: new (#4171)
decision, moved to the button's new place (#4548)

## Cases

| `agent-details-button.spec.ts` "at 1440 px the last button of the top bar hides the panel in each of the three chats, and the same press on the same point brings it back" | stays | Changed by #4548 from "at 1440 px each of the three chats opens with the panel, and the visible button closes and opens it" (#4171): only the whole app shows the three chat routes under one top bar. |
| `agent-details-button.spec.ts` "at 1440 px the face of the Agent whose chat is open shows and hides its panel in each of the three chats, and any other face opens its card" | stays | New (#4548): the strip stands in the Company's layout and the panel in each of the three routes. |
| `agent-details-button.spec.ts` "at 1440 px the wide choice is kept across reloads and another Agent's chat, with the server's first paint right" | stays | New (#4171): the server reads the cookie and draws the aside hidden or open in its HTML, across a reload and another Agent's chat. |
| `agent-details-button.spec.ts` "the first paint shows the button as the panel is, with a chat's head and never without one" | stays | New (#4548): only the server's own HTML and the whole stylesheet, with no code running, show what is painted before the page hydrates. |
| `agent-details-button.spec.ts` "at 1440 px the wide choice holds in a chat opened before it was made, reached again without a reload" | stays | New (#4171): only the whole app has the router's kept pages (`staleTimes`), where a chat drawn open before the choice came back open after it. |
| `agent-details-button.spec.ts` "at 900 px the panel starts closed, opens over the chat, and Escape, a press outside and Close give the focus back to the button" | stays | New (#4171), from the top bar and the face since #4548: the overlay and focus return at the tablet width. |
| `agent-details-button.spec.ts` "at 390 px the panel starts closed, opens over the chat, and Escape, a press outside and Close give the focus back to the button" | stays | New (#4171): the phone overlay, the 44px targets of its button in the chat's head and of Close, and focus return. |
| `agent-details-button.spec.ts` "the Team chat panel shows a Member and a Viewer none of another person's private Conversations or files, and a Viewer gets no control their Role lacks" | stays | New (#4171): the Team chat's panel reads with the member's own session, role and no Conversation's files. |
| `agent-details-button.spec.ts` "the chat head with a long title passes the layout walk at 390 px, and has the details button on a phone alone" | stays | New (#4171), without the button from 768px up since #4548: the layout walk measures the head of all three chats at this width. |
| `agent-details-button.spec.ts` "the chat head with a long title passes the layout walk at 900 px, and has the details button on a phone alone" | stays | New (#4171), without the button from 768px up since #4548: the layout walk measures the head of all three chats at this width. |
| `agent-details-button.spec.ts` "the chat head with a long title passes the layout walk at 1440 px, and has the details button on a phone alone" | stays | New (#4171), without the button from 768px up since #4548: the layout walk measures the head of all three chats at this width. |
| `agent-details-button.spec.ts` "the top bar holds the button beside Lead's dock, the notes and the bell from 768 to 1920 px, and each still works" | stays | New (#4548): the whole bar with all its controls, at the six widths. |
