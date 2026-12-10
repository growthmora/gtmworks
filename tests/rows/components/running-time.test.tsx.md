file: `components/running-time.test.tsx`
promise: While a Turn on the Engine's socket runs (#1549)
promise, in English and Arabic: the live line shows how long the Turn has run after its words ("Writing the reply… · 1:12")
promise, left to right in both directions and kept from the live region, grows each second on a fake clock and stops at the Turn's end; a Turn whose start is not known shows none, and a long one counts its hours; the Step running now counts its own time beside Running, which never breathes, and once the reply lands no count is left and its steps read "Used N tools · time" as before; a page whose live read opens 40 seconds into a Turn shows about 40 seconds, not 0; a view that arrives late never moves a running start forward, nor a call's start after a view that names no call, and a start named anew is counted anew.
runtime: 3 s
also guarded by: conversation-turns-steps.test.mjs (the starts the holder keeps and the times a reader joining mid-way is told)
also guarded by, conversation-socket.spec.ts (the whole path, and no usage line while the first Turn runs)
decision: new (#1549)
