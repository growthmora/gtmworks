file: `chat-steps.spec.ts`
promise: A reply's steps read from its Agent's Hermes session when the chat opens (#346): the Conversation is the Agent's Engine session (#883)
promise, whose tool calls are on screen, done and failed with a failed one's error under its row (#1640)
promise, with the turn's length, within one second of opening; with the session's read held five seconds, neither the first byte nor the Conversation's frame is held by it, and the messages and their steps arrive on their own request once it answers (#766, #875).
promise: Runs in the `chat-open` job with a machine to itself, on a pull request too (#421).
runtime: 5 s
also guarded by: hermes-session-steps.test.mjs (the driver)
also guarded by, conversations.test.mjs (which reply a turn is)
decision: new (#346)
decision, moved to its own job (#421)

## Cases

| `chat-steps.spec.ts` "a reply's steps on screen are its Hermes session's, and the chat shows them within one second of opening" | stays | Read live from the Engine through the server (#346): the reply's steps come from the Agent's session on its own profile in the fake Engine, none kept in the database, and the chat shows them within one second of opening (decision 0042), the moment they are drawn noted by the page itself, since a retrying expect's growing gaps stopped the clock up to half a second late once the messages became their own request (#875, #883). `hermes-session-steps.test.mjs` guards the reading and `conversations.test.mjs` which reply each turn belongs to. |
| `chat-steps.spec.ts` "a session read held five seconds holds neither the first byte nor the Conversation's frame, and the messages and steps arrive after" | stays | New (#766): ADR 0030 measured where it is judged: the Conversation's frame never awaits the Engine's session, whose messages are their own request since #875 and #883, which only this job's quiet machine can time. |
