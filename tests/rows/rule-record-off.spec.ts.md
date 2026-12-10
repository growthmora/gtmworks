file: `rule-record-off.spec.ts`
promise: The rule record and the approval of a lesson are gone (#929, spec #926): with two rules Ads was told, a Contributor's rule waiting as a learning suggestion with its item in "Waiting on you" and their log rows written straight into the database, Ads's page has no Rules list for the Owner, a Manager or a Contributor; Learning shows no rule, lesson, forget or restore and no waiting badge beside it; the suggestion, which waiting_list no longer returns (#1093)
promise, is neither in the "Waiting on you" column, nor in the sidebar's count, nor on Numbers; and the log rows already written about a rule and a lesson still read in words.
runtime: —
also guarded by: components/approval-queue.test.tsx (a learning suggestion left out)
also guarded by, components/learning.test.tsx (nothing about rules or lessons, in both languages)
also guarded by, removed-off.test.mjs (no product code names `agent_rules`)
decision: new

## Cases

| `rule-record-off.spec.ts` "an Agent's page has no Rules list, though the database holds its rules" | stays | Through the server and the database: the page the Owner, a Manager and a Contributor open draws no Rules list and none of the three rules the table still holds. |
| `rule-record-off.spec.ts` "Learning shows the learning mode and nothing about rules or lessons" | removed | #1483: the section draws no mode; renamed to "Learning shows nothing about rules or lessons", which keeps its promise. That no mode is drawn is `learning.spec.ts` "the Owner is offered no learning mode, and the server refuses a mode or a write approval sent anyway". |
| `rule-record-off.spec.ts` "Learning shows nothing about rules or lessons" | stays | Through the server: the Learning section draws what an Agent changes about itself and no rule, lesson, forget or restore, and Settings' list has no waiting badge beside Learning. |
| `rule-record-off.spec.ts` "a lesson suggestion written straight into the database is neither listed nor counted in Waiting on you" | stays | Through the server and the database: waiting_list no longer returns the item (#1093), and the column, the sidebar's count and Numbers leave it out. |
| `rule-record-off.spec.ts` "the Activity log still reads the rows already written about a rule and a lesson" | stays | A report through the server: the log rows a previous release wrote about a rule and a lesson read in words. |
