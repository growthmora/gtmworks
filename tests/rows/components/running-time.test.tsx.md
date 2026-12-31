file: `components/running-time.test.tsx`
promise: While a Turn on the Engine's socket runs (#1549, #5660), the line in its reply shows how long what it says now has run: the call made now since it began, the thinking since the last call ended or the Turn began ("Thinking 1m 12s"), left to right in both directions and kept from the live region, growing each second on a fake clock and gone at the Turn's end and once the reply lands; one whose start is not known shows none, and a long one counts its hours; a page whose live read opens 40 seconds into a Turn shows about 40 seconds, not 0; a view that arrives late never moves a running start forward, nor a call's start after a view that names no call, and a start named anew is counted anew.
runtime: 3 s
also guarded by: conversation-turns-steps.test.mjs (the starts the holder keeps and the times a reader joining mid-way is told)
also guarded by, conversation-socket.spec.ts (the whole path, and no usage line while the first Turn runs)
decision: new (#1549)
