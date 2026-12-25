file: `components/new-chat-commands.test.tsx`
promise: In an Agent's new chat (#4828), "/" asks for the Agent on screen's list: another one picked from the chips gets its own, never the one before it while the read is slow, and a Skill chosen from the first one's is let go.
promise: A first message that is a Skill goes to the commands route with the Agent, the project and the send key, and the page moves to its Conversation with the message drawn (#4828).
promise: A command that answers words says them in the chat, which stays, each Agent's chat keeping its own, and the first message then starts the same Conversation; a /loop's Conversation is gone to (#4828).
promise: A refused, a failed and a lost command keep the words, and the lost one is asked again under its first key and Conversation; words that name no command go as a message (#4828).
promise: An "@" in a command's words calls no other Agent (#4828).
promise: A list still open gets a Skill just added, keeps the entry marked, and waits no more once closed (#5068).
runtime: 4 s
also guarded by: conversation-commands.spec.ts (the same through the server); conversation-commands.test.mjs (what the server keeps of a first command)
decision: new (#4828)
