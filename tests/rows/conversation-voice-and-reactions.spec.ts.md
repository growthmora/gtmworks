file: `conversation-voice-and-reactions.spec.ts`
promise: Asked for a voice note in Arabic or in English, an Agent sends one that plays in its reply with its length and its words to read, in a private Conversation and in a Team chat; a person who may not read the chat cannot open its sound (#4567).
promise: The Agent's reaction shows on the person's message while the Agent still works, changes and is taken back, with no reload (#4567).
runtime: 20 s
also guarded by: conversation-reply-media.test.mjs, team-chat-files.test.mjs (the reads and the route's refusals)
also guarded by; plugin-voice-note.test.mjs, plugin-reactions.test.mjs (what the Agent may ask of the tools)
decision: new (#4567)

## Cases

| `conversation-voice-and-reactions.spec.ts` "asked by voice in a private Conversation, in Arabic and in English, the Agent answers with a note that plays and can be read, and only who may read the chat hears it" | stays | New (#4567): a browser plays the sound through the file route and reads its length; another Member and a signed-out page get the missing page. |
| `conversation-voice-and-reactions.spec.ts` "a voice that fails says so on its Step, and the Agent answers in writing" | stays | New (#4567): no empty player is drawn for a note that was not recorded. |
| `conversation-voice-and-reactions.spec.ts` "the Agent's reaction is on the person's message while it still works, changes, and is taken back, with no reload" | stays | New (#4567): the page reads the session in the middle of a Turn, and draws neither a second message nor a Turn that was cut. |
| `conversation-voice-and-reactions.spec.ts` "in a Team chat every Member hears the voice note and sees the reaction, with no reload, and someone outside the Company hears nothing" | stays | New (#4567): a Viewer's page is told as the sender's is. |
| `conversation-voice-and-reactions.spec.ts` "on a computer a voice note and a reaction stay inside the chat" | stays | New (#4567): 1440x900, in Arabic and in English. |
| `conversation-voice-and-reactions.spec.ts` "on a phone a voice note and a reaction stay inside the chat" | stays | New (#4567): 390x844, in Arabic and in English. |
