file: `components/team-chat-note.test.tsx`
promise: The note under a Team chat's thread (#2501) says "Open your private chat" once, in English and in Egyptian Arabic: its sentence ends where the explanation ends, and one link follows, to the Agent's private chat, holding the Agent's name in its own direction (`<bdi>`).
runtime: 2 s
also guarded by: team-chat.spec.ts (the note in the whole app)
decision: new (#2501)
