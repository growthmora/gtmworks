file: `conversation-chat-options.spec.ts`
promise: A Conversation's own options and context gauge (#3707 closing slice): its context count and token use, its model chosen only from what the Company's Providers offer, fast mode, whether its reasoning shows and Plan first are changed on the Engine's session alone and read back after a reload; the Agent's profile stays as it was; a Manager and a Contributor change their own chat, a Viewer opens no private chat and is refused by the routes.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of an open chat's options and gauge for each role that sees it at 1440 and 390, dark.
runtime: 10 s
also guarded by: conversation-options.test.mjs (the session's usage and config.set, no browser)
also guarded by, route-permissions.test.mjs (any Member reads their own, a writer changes)
decision: new (#3707)

## Cases

| `conversation-chat-options.spec.ts` "an Administrator reads the context gauge, changes the chat's model, fast mode and reasoning on its session alone, and Plan first fills the box" | stays | Added with #3707. Only a browser shows the gauge reading `session.usage`, the offered model list, the three session-scoped writes, Plan first filling the box, the values kept after a reload, the profile untouched and the route refusing a model no Provider offers. |
| `conversation-chat-options.spec.ts` "a Manager and a Contributor change their own chat's options, while a Viewer is refused and opens no private chat" | stays | Added with #3707. Only a browser shows a Manager and a Contributor changing their own session's options, a Viewer getting the missing page on a private Conversation, and the read and write routes refusing them. |
