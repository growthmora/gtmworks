file: `conversation-reactions.spec.ts`
promise: Reactions on a message of a private Conversation whose Turns run on the Engine's socket (#1492): the person reacts to their Agent's reply from React's picker of six, Esc closes it and gives the focus back, a choice replaces the one before and stays after a reload where the fake Engine keeps it as the pinned one does, pressing their own chip or choosing it again takes it off, a choice the Engine refuses goes back to the one it kept, and a reaction starts no Turn; the Agent's own reaction shows with its face on the person's message and cannot be pressed, and none is drawn under its reply; a choice sent twice, or three times at once, keeps it, and the person's own message or a row the session lacks takes none; another Member's react is not found.
runtime: 20 s
also guarded by: conversation-turns-react-branch-import.test.mjs (the holder's `message.react`)
also guarded by; engine-message-reactions.test.mjs (the fake against the probe)
decision: new (#1492)

## Cases

| `conversation-reactions.spec.ts` "a person reacts to the reply, replaces it, takes it off, and each is where Hermes keeps it after a reload" | stays | New (#1492): React, the six, Esc, a reaction replaced and taken off by its chip and by choosing it again, each on the reply's row in the Engine and on the page after a reload, with no second message. |
| `conversation-reactions.spec.ts` "the Agent's own reaction to the person's message shows with its face and cannot be pressed, and none is drawn under its reply" | stays | New (#1492): an Agent's reaction the Engine keeps on the person's message is a chip with its face and no button; one on the reply is not drawn, as the design reacts only to the person's message. |
| `conversation-reactions.spec.ts` "a choice sent twice, or three times at once, keeps it, and only the Agent's reply takes one" | stays | New (#1492, Codex, CodeRabbit): the write names the reaction wanted and runs one at a time for a reply, so the Engine's Tapback does not take it off on a repeat or on three at once, and a row that is not the Agent's reply is not found. |
| `conversation-reactions.spec.ts` "another Member cannot react in someone else's Conversation" | stays | New (#1492): the write is read through the person's own Conversation, so another Member's is not found and the Engine's row keeps nothing. |
| `conversation-reactions.spec.ts` "where a Company's Turns are not on the socket, what the Engine keeps shows and no React is offered" | removed | #1511: every Company's Turns run on the Engine's socket, so there is no Company where React is not offered. |
