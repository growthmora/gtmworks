file: `components/approval-queue.test.tsx`
promise: "Waiting on you" reads each item's details by its own kind: the old board's approvals and the mentions in its Cards' notes are no rows of it since the old board is switched off, and none of its tables is read (#846)
promise; a Conversation's question, handed step and request to act on the old record are none either (#883)
promise; an item a Channel left (a mention, a question, a handed step, a permission request) is no row of it and no part of its count since Channels are switched off, and no Channel table is read for it (#923)
promise; a learning suggestion left from before is no row of it and no part of its count since the approval of a lesson is gone, and no table is read for it (#929)
promise; a request for an Agent, a request to open one and a change proposal left from before are none either since the request queues are gone, and none of their tables is read (#930).
runtime: 1 s
also guarded by: board.spec.ts (Waiting on you's rows on the app)
also guarded by, channels-off.spec.ts
also guarded by, rule-record-off.spec.ts and request-queues-off.spec.ts (the page, the sidebar's count and the Numbers page)
decision: new
