file: `components/team-chat-place.test.tsx`
promise: "Load earlier messages" in a Team chat puts its page above the reader, who stays on the message they were at.
promise: A message another Member writes moves no one who reads back and is followed by a reader at the chat's end; a message sent takes its sender to the end.
promise: A reader at the end stays there as the chat grows shorter (a phone's keyboard, a note over the box) and taller, and one who reads back is left where they are.
runtime: 15 s
also guarded by: conversation-read.spec.ts (a private Conversation's reader's place)
decision: new (a Company a year old)
