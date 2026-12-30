file: `writes.spec.ts`
promise: A wait for the pages' writes ends with the answer of the last write sent, waits for no read, lets go of a write whose page closed, and goes on beside one the test itself holds back (#4772).
promise: A page is left (`goto`, `reload`, `goBack`, `goForward`) once the writes its test's pages sent are answered (#4772).
runtime: 3 s
also guarded by: —
decision: new (#4772)
| `writes.spec.ts` "the wait ends as the last write a page sent is answered, and a read is none to wait for" | stays | New (#4772): what `laneRowsAsync` waits for. |
| `writes.spec.ts` "a write whose page closed is over, and one the test holds back does not hold the test" | stays | New (#4772): the two writes no answer comes to. |
| `writes.spec.ts` "a write is over once its answer has come, though the page reads no more of it than its status" | stays | New (#4772): the browser never says that such a request finished, and each later read of the database waited 2 s (`invite-link.spec.ts`, two retries on 2026-12-25). |
| `writes.spec.ts` "a write the test holds back is waited for once, not again before each read after it" | stays | New (#4772): a page left open with a write out slowed every read after it. |
| `writes.spec.ts` "a page is left once the writes sent are answered, and one the test holds back is left behind" | stays | New (#4772): a page left with a write out was drawn from before it (`agent-archive.spec.ts`, seed 20261225-1). |
