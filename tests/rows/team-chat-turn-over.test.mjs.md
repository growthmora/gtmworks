file: `team-chat-turn-over.test.mjs`
promise: A Team chat's live read (lib/team-chat-live.mjs, #4607) tells the end of each Turn that was over before it looked, once each and in order, and follows the next one: a busy server ends a short Turn before its reader wakes, and a Turn skipped told its page nothing, so an Agent made in it was never written down.
runtime: 0.5 s
also guarded by: team-chat-administrator.spec.ts (the page)
decision: new (#4607)
