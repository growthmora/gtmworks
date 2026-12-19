file: `components/rail-inbox-badge.test.tsx`
promise: The rail's Inbox badge (#3701) pops once when more waits on the reader than before during a visit, and not on its first count or a count that falls (#131).
runtime: —
also guarded by: components/motion.test.tsx (the pop held still under reduced motion); frame.spec.ts (the badge's count and the Inbox's name)
decision: new (#3701)
