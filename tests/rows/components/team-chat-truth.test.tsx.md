file: `components/team-chat-truth.test.tsx`
promise: A Team chat send whose answer was lost is asked again under its key and is one message; one never answered says it may have been sent and keeps its words (`app/c/[slug]/team/[agent]/team-chat.tsx`, #4214)
promise: A Team chat that can no longer be read says so in place of "writing", with Try again, and reads on once it can (#4214)
promise: A refused send leaves the turn before it as not answered, with nobody writing (#4214)
promise: "Load earlier messages" goes for good once the whole history is read (#4214)
promise: A read asked before one already drawn changes nothing when it answers late (#4214)
runtime: 14 s
also guarded by: team-chat.spec.ts (the chat on the local stack)
decision: new (#4214)
