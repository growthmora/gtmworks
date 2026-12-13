file: `team-turn-reply.test.mjs`
promise: A Team chat Turn's reply is drawn once (#2731): while the Turn is drawn live, a reply the session holds beyond those the page held when the Turn began waits for the Turn's end, and the replies held before it, the cards and every other message stay; with no Turn drawn live every message is drawn. The Agent's replies are its own words, no card or notice.
promise: A reply a person's message follows is an ended Turn's and is drawn, though the page did not hold it when the live Turn began (#2695: a page whose live read began on the second of two queued Turns).
runtime: 0.1 s
also guarded by: sidebar-doors.spec.ts (the Team chat's reply is one message), team-chat.spec.ts
decision: new (#2731)
decision, extended (#2695)
