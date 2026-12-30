file: `components/reads-in-order.test.tsx`
promise: The one door a screen's reads go through (`ask` and `take` of `lib/read-order.ts`, `useReads` of `app/settled.tsx`, #4455, #4772): of two reads, the newer one's answer is what stays drawn whichever lands last; a change drops the reads asked before it; a read that fails says so only when no newer answer is drawn; the region round it is busy from its first frame until every read is answered or let go.
promise: The Kanban board's switcher keeps a person on the board they just made when a list asked before it was made lands last (#4455).
runtime: 1 s
also guarded by: ordered-reads.test.mjs
decision: new (#4455)
