file: `components/team-live.test.tsx`
promise: A Team chat page's live read of a Turn (#2081, `app/c/[slug]/team/[agent]/team-live.ts`): a read that only says the Agent's Engine cannot be reached is a failed read, asked again slower each time and never twice a second for as long as the page stays open.
promise; a read that ended with the page still open is asked again at once, so the next Turn is drawn.
promise; the page is told when each Turn's first line is read, once, and again for the Turn after an end, so it can tell whether the session holds that Turn's own reply when it ends (#2695).
runtime: 3 s
also guarded by: team-chat.spec.ts (the live Steps through the app)
decision: new (#2081)
decision, extended (#2695)
