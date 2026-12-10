file: `components/composer-attachments.test.tsx`
promise: A box whose Turns run on the Engine's socket (#1494; design-reference-conversation: 1-box-draft-attachments): the "+" menu says the limits under Attach a file and adds a link, and the picker takes any kind; each file is one tile with its kind and size, one this cannot read says "Could not preview" from the start; a tile opens its preview over the box (a spreadsheet's first rows)
promise, Esc or × closes it and the focus goes back to the tile, and Remove from the message takes it out; a file past 20 MB is left out and named with the limit, with Add a link to it instead opening the link field, and an empty one is left out with its own line, not the size one (#1586)
promise; files past five are left out and named; a paste longer than 3,000 characters is one "Pasted content" tile with the words as they were, and Put it back as text moves it into them; a pasted image is "Pasted image" with the time it was pasted; Add a link takes a link typed without its scheme, says when something is not one, previews its address only, and the message goes with it alone; files dragged over the Conversation draw "Drop files to attach" and dropped there are attached, let go elsewhere are ignored; the tiles in Egyptian Arabic.
runtime: 5 s
also guarded by: conversation-attachments.spec.ts (the app, on the fake Engine)
decision: new (#1494)
