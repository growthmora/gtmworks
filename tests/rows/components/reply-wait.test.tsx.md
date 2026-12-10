file: `components/reply-wait.test.tsx`
promise: The reply's wait (#1066): a Conversation driven through a live Run to its reply reports one `reply_drawn`, with no `from`, whose `ms` is at least the session read's delay after the live read's end and no more than the time to the drawn reply, one for a quick Run its person started from the page, whose live read only says it ended, and the wait counted from the end line, not from the read closing after it; no report for a reply already there when the Conversation opens, one that lands while the tab is hidden, one no Run seen working came before (the empty view a read opens with is not seeing it)
promise, or one a later refresh draws after a Run that failed, or a reply drawn before the end of its Run, after which a later Run that failed with words of its own does not take that end.
runtime: 2 s
also guarded by: unit.test.mjs (the line `/api/waits` writes)
decision: new (#1066)
