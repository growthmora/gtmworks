file: `components/made-first-open.test.tsx`
promise: The first time something an Agent made, or a whiteboard, is opened beside a chat, it is drawn as its code arrives, with none of the 300 ms React holds what replaces a Suspense fallback (#5289).
runtime: 1 s
also guarded by: components/later.test.tsx (how such a part is drawn)
decision: new (#5289)
