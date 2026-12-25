file: `team-chat-earlier.test.mjs`
promise: One load of a Team chat's earlier messages holds at least three messages, or reaches the chat's start, also where every Turn holds more than 50 tool rows; the loads together hold every message once, in order, each reply with every Step of its Turn, and none costs more than six requests of the Engine.
promise: A chat that grows while it is read back skips no message, and a Turn longer than one load goes back is passed in a few loads.
runtime: 0.5 s
also guarded by: hermes-session-messages.test.mjs (the read under it), components/team-chat-place.test.tsx (the page's side)
decision: new (#5142)
