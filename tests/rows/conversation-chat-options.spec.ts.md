file: `conversation-chat-options.spec.ts`
promise: A Conversation's own options and context gauge, drawn in its Agent's Activity Conversations section (#3707 closing slice, #4042): its context count and token use, its model chosen only from what the Company's Providers offer, fast mode, whether its reasoning shows and Plan first (opening the chat with /plan in its box) are changed on the Engine's session alone and read back after a reload; the Agent's profile stays as it was; a Manager and a Contributor change their own chat, a Viewer opens no private chat and is refused by the routes.
promise: With DELIVERY_SHOTS=1 a test defined only then writes the delivery screenshots of the Agent Activity Conversations options and gauge for each role that sees it at 1440 and 390, dark.
runtime: 10 s
also guarded by: conversation-options.test.mjs (the session's usage and config.set, no browser)
also guarded by, route-permissions.test.mjs (any Member reads their own, a writer changes)
decision: new (#3707)

## Cases

| `conversation-chat-options.spec.ts` "an Administrator reads a chat's context gauge and changes its options on its Agent's Activity tab, and Plan first opens the chat with /plan in its box" | stays | Added with #3707, moved to Agent › Activity › Conversations with #4042. Only a browser shows the gauge reading `session.usage`, the offered model list, the three session-scoped writes, Plan first opening the chat with `/plan ` in the box, the values kept after a reload, the profile untouched and the route refusing a model no Provider offers; the Conversation's composer draws no options. |
| `conversation-chat-options.spec.ts` "a Manager and a Contributor change their own chat's options, while a Viewer is refused and opens no private chat" | stays | Added with #3707, moved to Agent › Activity › Conversations with #4042. Only a browser shows a Manager and a Contributor changing their own session's options, a Viewer getting the missing page on a private Conversation and seeing none of another person's chat options on the Agent's Activity, and the read and write routes refusing them. |
| `conversation-chat-options.spec.ts` "the first message in an empty chat brings that chat into its Agent's Conversations beside it, with no reload" | stays | New (#4132): only a browser shows the details panel, drawn before the Conversation had a session, listing that Conversation with its options once its first message is sent, without a reload. |
