file: `message-sending.spec.ts`
promise: A Conversation with Lead on the lane's fake Hermes that answers a message's send late (#756; held by the test until the message is drawn, #1945): the message sent is drawn at once, as the page's own drawing of it (`sending`)
promise, with the line under the transcript reading "Thinking…"; once the reply lands the message is there once, the stored one.
promise; a new chat's first message is drawn the moment Send is pressed, with "Thinking…", while the Engine is slow to take it and the page stays on the New chat; the page moves to the Conversation once the send is answered, and the message is there once after the reply (#2784).
promise: Its 200 ms budget is `message-drawn.spec.ts`'s, measured with the machine to itself (#1945).
runtime: 15 s
also guarded by: components/message-sending.test.tsx (the screen, the refusal and the channel)
decision: new (#756)
decision, extended (#2784): the New chat draws its first message as an open Conversation does.

## Cases

| `message-sending.spec.ts` "a message sent while the Engine is slow to take it is on screen at once, the line reads Thinking, and it is there once after the reply" | stays | The whole path of #756: the send waits on the Engine taking the message, and the page does not. |
| `message-sending.spec.ts` "a new chat's first message is drawn at once, with Thinking, while the Engine is slow to take it, and once on its Conversation" | stays | The whole path of #2784: the new Conversation's send waits on the Engine opening its session and taking the message, and the New chat page does not. |
