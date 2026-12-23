file: `components/team-chat-not-read.test.tsx`
promise: A Team chat whose first read failed says so with Try again, reads again on its own with useReadAgain's growing pause, and draws the chat in the line's place once one lands; Try again reads at once, and an answer that says it never will be read stops reading on its own (#4157).
runtime: 0.5 s
also guarded by: team-chat.spec.ts (the whole page, its server's first read failing)
decision: new (#4157)
