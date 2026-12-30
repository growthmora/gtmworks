file: `components/team-chat-reads.test.tsx`
promise: A page of older Team chat messages asked before the newest page took the transcript's place never joins it, whichever lands last, and the way back is then read from the window drawn (#4455).
runtime: 2 s
also guarded by: components/team-chat-truth.test.tsx (an older answer of the newest page)
decision: new (#4455)
