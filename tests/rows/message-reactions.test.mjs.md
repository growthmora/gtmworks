file: `message-reactions.test.mjs`
promise: The six reactions and their emoji (#1492): each is one emoji and back, an emoji with or without its variation selector reads as its reaction, any other is none, and a row's `display_metadata.reactions` reads as the person's own and the Agent's, none when it holds neither.
runtime: 0.1 s
also guarded by: conversation-reactions.spec.ts (the chips on the page)
decision: new (#1492)
