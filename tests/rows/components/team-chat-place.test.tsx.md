file: `components/team-chat-place.test.tsx`
promise: Scrolling up in a Team chat reads the earlier messages with no press, once however often the reader scrolls meanwhile, and the reader stays on the message they were at; a chat opened at its end reads none, and one too short to scroll is filled and no further (#5142).
promise: Earlier messages that did not load say so, are not asked for again by scrolling, and load on a press, the keyboard staying on the button (#5142).
promise: One load goes on until it drew three messages, whatever each answer brings; a cite's jump ends at its words though a page lands on the way (#5142).
promise: A message another Member writes moves no one who reads back and is followed by a reader at the chat's end; a message sent takes its sender to the end.
promise: A reader at the end stays there as the chat grows shorter (a phone's keyboard, a note over the box) and taller, and one who reads back is left where they are.
runtime: 15 s
also guarded by: conversation-read.spec.ts (a private Conversation's reader's place)
decision: new (a Company a year old)
decision, extended (#5142)
