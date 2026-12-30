file: `conversation-choice.spec.ts`
promise: A Manager and an Administrator pick the model and the thinking level of their own Conversation under its message box, in two presses, and go back in one (#5604); it holds after a reload and an Engine restart and reaches no other Conversation; a Contributor and a Viewer see, read and change none of it; it stands in no Team chat, new chat or other person's Conversation; it only names while a Turn runs; and it stays on a phone's screen.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of the control closed and open at 1440 and 390, dark.
runtime: 45 s
also guarded by: conversation-choice.test.mjs (the picks on the session, no browser); components/chat-choice.test.tsx (what it asks for and says); engine-commands.test.mjs (/model and /reasoning by Role)
decision: new (#5604)

## Cases

| `conversation-choice.spec.ts` "manager: a model and a thinking level picked under the box are this Conversation's alone, run its next Turn, and go back in one press" | stays | New (#5604): only a browser shows the pick, the Engine's session it reaches and the Turn that runs on it as one path, with the Engine's note of the change never drawn. |
| `conversation-choice.spec.ts` "admin: a model and a thinking level picked under the box are this Conversation's alone, run its next Turn, and go back in one press" | stays | New (#5604): the same for an Administrator. |
| `conversation-choice.spec.ts` "a pick shows after a reload and an Engine restart, and another Conversation with the same Agent keeps the Agent's" | stays | New (#5604): only a browser shows the control reading the stored session again, and none before a first message. |
| `conversation-choice.spec.ts` "opening a Conversation and sending three messages asks the Engine for no model list, and opening the control asks for one" | stays | New (#5604): counted at the Engine, through the pages and routes a person's open and sends go by. |
| `conversation-choice.spec.ts` "while a Turn runs the control only names what it runs on, a change is answered 409, and the Turn goes on as it was" | stays | New (#5604): the page's reading of a running Turn and the route's refusal, together. |
| `conversation-choice.spec.ts` "a Contributor and a Viewer find no control, read none of it and change none of it; a Contributor still shows and hides reasoning" | stays | New (#5604): the route's own Role check, on real sign-ins, and what the Activity tab leaves them. |
| `conversation-choice.spec.ts` "no control in a new chat, the Team chat or another person's Conversation, whose model an Administrator does not pick either" | stays | New (#5604): each place on its own page. |
| `conversation-choice.spec.ts` "with the models unread the control says so and the box still sends; a change the Engine refuses leaves the old value and says why; a switched-off Provider's models are not offered" | stays | New (#5604): the Company's switch, read from the database, through the route to the menu. |
| `conversation-choice.spec.ts` "a picked model no Provider serves any more gives way to the Agent's, and one line names both; /model and /reasoning open the control" | stays | New (#5604): the send's answer and the typed commands reaching the control beside the box. |
| `conversation-choice.spec.ts` "on a phone a long model name and a long Arabic message stand apart from Send, and the open menu stays on the screen" | stays | New (#5604): only a browser measures it. |
