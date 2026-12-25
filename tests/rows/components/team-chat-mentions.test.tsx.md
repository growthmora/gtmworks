file: `components/team-chat-mentions.test.tsx`
promise: A Team chat's "@" lists the Members first, two of one name told apart (#5084); each picked by keyboard or pointer is sent by who they are, follows every edit and undo, and is kept over a reload, with a file and when refused. A name typed, or changed after it was picked, mentions nobody. A command with a mention waits, with one press that keeps the names.
promise: One of two people of one name taken out leaves the right one mentioned, after a reload too. A chat read while nobody looks at its tab says so.
promise: A sent message draws each mention apart in its own direction and the reader's own marked, no wider than a phone. The bell has a line for each, with or without the Plan board, by its time and under All and Mentions, that opens the chat at the message and is marked read by itself or with all; a Member nobody mentioned, with no Plan board, has no bell.
runtime: 12 s
also guarded by: components/shell-bell.test.tsx (the bell's own rules), team-chat-mentions.spec.ts (several people on a whole stack)
decision: new (#5084)
