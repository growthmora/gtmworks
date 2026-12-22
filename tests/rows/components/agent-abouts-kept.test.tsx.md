file: `components/agent-abouts-kept.test.tsx`
promise: Another tab or screen of the same Company keeps the Agents' Abouts on screen until its own read answers and then shows that answer; a read that fails leaves none, and another Company never shows the last one's (#4074).
runtime: —
also guarded by: agents-place.spec.ts (an Agent's page tab by tab)
decision: new (#4074)
