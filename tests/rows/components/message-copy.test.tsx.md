file: `components/message-copy.test.tsx`
promise: The row under a message (#1477): Copy puts a reply's Markdown source and a person's words on the clipboard and the button says "Copied"; "Copy full response" copies every part of a Turn's reply in order, Copy then taking the last part, and a reply in one part has Copy alone; a refused clipboard says "Not copied" and claims nothing; the row is a toolbar the keyboard reaches and moves along; a Viewer in the Team chat copies a reply and a Member's message; on a phone, tapping an older reply that is a file alone opens its row; the Egyptian Arabic wording.
runtime: 2 s
also guarded by: conversation-read.spec.ts (the parts read from the Engine's session, copied in the whole app)
also guarded by, team-chat.spec.ts (a Viewer copies in the whole app)
decision: new (#1477)
