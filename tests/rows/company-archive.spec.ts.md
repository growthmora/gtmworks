file: `company-archive.spec.ts`
promise: An Administrator sets After 12 hours in Settings › Company: the control counts the two Agents set differently before the save, every Agent's profile holds the three keys and each Agent gets one archive row (#3912).
promise: A Conversation idle past 12 hours reads as archived after the Engine's sweep, which the test triggers, without waiting a fixed time (#3912).
promise: A Manager reads the Company control with no change, and the server refuses their save (#3912).
runtime: —
also guarded by: company-archive.test.mjs (the service and new Agent inheritance)
also guarded by; docs/engine-probes/session-auto-archive.md (the pinned Engine's sweep)
decision: new

## Cases

| `company-archive.spec.ts` "an Administrator sets After 12 hours: the control counts the two Agents set differently, every profile holds the three keys, and each Agent gets one archive row" | stays | New (#3912): the Company control saves 12 hours through the route, every profile gets the three Engine keys, and the log has one archive row per Agent. |
| `company-archive.spec.ts` "a Conversation idle past 12 hours reads as archived after the Engine's sweep, which the test triggers, without waiting a fixed time" | stays | New (#3912): one tick of the fake Engine's sweep marks the idle Conversation archived and leaves the fresh one, read on the member's lists. |
| `company-archive.spec.ts` "a Manager reads the Company control with no change and the server refuses their save" | stays | New (#3912, #3986): a Manager reads the Company control as a fact with no select and its line, and the route refuses their POST, leaving every profile as saved. |
