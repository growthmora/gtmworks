file: `components/team-chat-empty.test.tsx`
promise: A Team chat draws no empty Goal or Running strip, draws Running now · 1 only while a Turn runs, shows its starters only before the first message, and spaces the starters 8px above the composer at 390 × 844 and 1440 × 900 (#3978).
runtime: 3 s
also guarded by: team-chat.spec.ts (starters in the whole app)
decision: new (#3978)
