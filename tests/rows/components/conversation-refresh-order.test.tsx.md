file: `components/conversation-refresh-order.test.tsx`
promise: Two reads of a Conversation's session asked one after the other: the older page, which holds the person's message but not the reply the newer read drew, is ignored and the reply stays; and when the earlier-asked read answers last with a message the drawn page lacks, changed words under the same message id, or one message fewer (an /undo)
promise, the page asks again, the discarded read returns `again`, and the new page is drawn, with a failed replacement read retried until one lands; a discarded read that failed with `unread` or `unreachable` also answers `again`, so the live wait retries (#1699 review)
promise; a newest page that shares nothing with the drawn window does not replace it while the person's older page is being read, and that older page lands before the window they were reading, while a tab return's own read, held for that older page, is asked again and draws the newest page (#2208)
promise; a question read from an older page stays when a newest read of the same Run's reply lands afterwards, since the newest page says nothing of the row older than its window (#2211).
runtime: 0.2 s
also guarded by: conversation-socket.spec.ts (the same Turn-start read on the page)
also guarded by; conversation-read.spec.ts (the older page read on a scroll to the top)
also guarded by; conversation-steer.spec.ts (a question a page before its Run's reply stays beside it)
decision: new (#1699)
