file: `components/failure-notice.test.tsx`
promise: A server action that cannot be sent shows "Something went wrong" and is reported to `/api/client-errors`; one the browser cuts off because the page is going (a reload, a link away: refused after beforeunload, then pagehide) is neither shown nor reported, and a page the back-forward cache shows again reports a failure again (#2906).
runtime: 0.3 s
also guarded by: client-errors.test.tsx (what a report sends)
also guarded by: cloud-verify (the journey's reload in step 3)
decision: new (#2906)
