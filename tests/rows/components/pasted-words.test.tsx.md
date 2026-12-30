file: `components/pasted-words.test.tsx`
promise: Words copied in a document, an email or a sheet and pasted keep what the plain text loses (#5311): headings, bold, lists in lists, to-dos, tables, quotes, code and links as Markdown, and in a chat the lists' marks and the links' addresses alone; a word processor's lists too. Words with nothing of the kind, code from an editor and Markdown come as they are, and a box with no room for more takes the plain words.
promise, security: a link leads to the web or an email address alone, and nothing of what was copied runs or loads.
runtime: 1 s
also guarded by: plan-board-board.spec.ts (a brief pasted in the Plan board's boxes)
also guarded by, conversation-rerun.spec.ts (a link pasted in a message being edited)
decision: new (#5311)
