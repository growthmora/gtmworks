file: `components/message-box-input.test.tsx`
promise: The box's input history, undo and emoji (#1468, A10, A11, A17): Up in an empty box brings the last sent message, Up again the one before and stops at the oldest, Down walks back to the empty box with the caret at the end; a box with text, or a recalled message once changed, keeps Up for the caret; a message sent while walking does not move the walk, and a refused send ends it; an Arabic message comes back in an Arabic box with its own direction.
promise: Ctrl+Z steps back through a typing burst, a paste and a picked "@" entry, Ctrl+Shift+Z and Ctrl+Y redo, and a new edit drops the redo; with an Arabic keyboard Ctrl and the Z key undo and redo.
promise: `:smile:` becomes 😄 as its colon is typed, in English and Arabic text, and Ctrl+Z gives the shortcode back; 10:30:45, an unknown code and a pasted shortcode are left alone.
promise: After a refused send, the same text brought back by an undo and a redo goes again with the same send key (#877)
promise, and the same text with a file added since goes with a key of its own.
runtime: 3 s
also guarded by: emoji-shortcodes.test.mjs (the shortcode rule and table)
also guarded by; components/conversation.test.tsx (the Conversation's sent messages reach the box)
decision: new
