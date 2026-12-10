file: `conversation-links.test.mjs`
promise: A Conversation linked in a message (#1505, lib/conversation-links.mjs): the server writes Hermes Desktop's `@session:<profile>/<id>` line for each Conversation the page names, from its row and its Agent's profile, only for one of the sender's own with an Agent they see; someone else's (even one the database would hand back)
promise, one with a hidden Agent, one whose session the Engine does not hold (the id the database chose before a first send)
promise, one with no session yet, the one the message is in, one named twice, more than five, or a row that would not read back as one line refuse the message; a message linking nothing asks nothing; a message sent again (Try again) carries its linked Conversations only while each is still the sender's to link; a line reads back as its profile and session, and a page's links as the reader's own Conversations.
runtime: 1 s
also guarded by: conversation-turns-attachments.test.mjs (the line at the head of the Turn)
also guarded by, conversation-link.spec.ts (dragged on a person's page)
decision: new (#1505)
