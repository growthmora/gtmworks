file: `components/team-chat-note.test.tsx`
promise: The note under a Team chat's thread that sent a Member to their private chat (#2501) is gone since #2083, whose cards are answered in the Team chat itself: in English and in Egyptian Arabic, for a Member who may write and for a Viewer, no line and no link sends them to a private chat.
runtime: 2 s
also guarded by: team-chat.spec.ts (the note gone in the whole app)
decision: new (#2501)
decision, changed (#2083)
