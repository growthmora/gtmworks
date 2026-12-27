file: `components/chat-stands-still.test.tsx`
promise: While an answer is written, in a private chat and in a Team chat alike, the text stands still as long as words are chosen in it or a message's menu is open; let go, the reader is at the end again and follows it, or, once much more was written meanwhile, stays where they are (#5328).
promise: An answer nobody touches is followed, words chosen elsewhere hold nothing, a reader who scrolled up is left where they are, and a message of their own takes them to the end (#5328).
promise: Words chosen in the paragraph, the bold words or the code still being written stay chosen at each new word and once the answer is stored, in English and in Arabic with a name in it, and a press that went down there stays where it went down (#5328).
promise: On a phone, in a private chat and in a Team chat alike, a tap does what was tapped: the text stands still from the finger going down until the tap's click, a press that ends with none lets go too, and what a tap opens at the chat's end is in sight at once (#5358).
runtime: 7 s
also guarded by: conversation-follow.spec.ts (a private Conversation's own message and the reply after it), components/team-chat-place.test.tsx (a Team chat's place)
decision: new (#5328)
decision, extended (#5358)
