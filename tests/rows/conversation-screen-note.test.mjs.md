file: `conversation-screen-note.test.mjs`
promise: The line the Engine adds to a person's message when an Agent's Screen starts or stops (#5400), in the rows the pinned Engine stored: the message is drawn with its own words, images, files and links, read from `typed_ask`; a row without it loses only the whole note under an image at its end; a person's own line starting "Bot Screen:" stays; a preview and a search excerpt show none of it.
runtime: 0.3 s
also guarded by: conversation-turns-retry.test.mjs (the same words sent again)
decision: new (#5400)
