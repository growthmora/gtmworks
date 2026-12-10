file: `message-sending.spec.ts`
promise: A Conversation with Lead on the lane's fake Hermes that answers a message's send late (#756; held by the test until the message is drawn, #1945): the message sent is drawn at once, as the page's own drawing of it (`sending`)
promise, with the line under the transcript reading "Thinking…"; once the reply lands the message is there once, the stored one.
promise: Its 200 ms budget is `message-drawn.spec.ts`'s, measured with the machine to itself (#1945).
runtime: 15 s
also guarded by: components/message-sending.test.tsx (the screen, the refusal and the channel)
decision: new (#756)

## Cases

| `message-sending.spec.ts` "a message sent while the Engine is slow to take it is on screen at once, the line reads Thinking, and it is there once after the reply" | stays | The whole path of #756: the send waits on the Engine taking the message, and the page does not. |
