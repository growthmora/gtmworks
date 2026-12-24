file: `components/numbers.test.tsx`
promise: With no app connected the Numbers figures are unavailable, never a number, with a way to connect an app, and the period switch keeps it so; on a phone the period buttons keep the reference's 26px pills at the head's end in English and Arabic, and the Activity log's filters their 34px fields, each with a 44px tap area.
promise: (moved from numbers.spec.ts and phone-tap-areas.spec.ts, #218)
promise: An Agent waiting for the company's API key gives that reason and opens "Waiting on you", in English and Arabic.
promise: (#299)
promise: Each figure with a value counts from 0 to it in 650ms on the reference's curve (87.5% at 325ms) in the reader's digits and ends on the exact value, an unavailable one does not count, a period change counts from the number shown (also mid-count) and holds a figure that did not change, a screen reader is given the value from the first frame, and with reduced motion the value is drawn at once.
promise: (#134)
promise: "What the agents did this week" draws a stop at the Engine's own stop time, never at the moment of the read, and still draws a Task the Engine finished this week after a person archives it, each line opening its Card (#3339)
promise; "more this week" counts the log lines past the ones read, and the open list says they are in the Activity log.
runtime: 0.6 s
also guarded by: numbers.test.mjs (figures and sources)
also guarded by, agent-key-wait.test.mjs (the wait the row shows)
decision: new
decision; extended (#299, #134)
decision, extended (#3339)
