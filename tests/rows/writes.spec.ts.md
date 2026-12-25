file: `writes.spec.ts`
promise: A wait for the pages' writes ends with the answer of the last write sent, waits for no read, lets go of a write whose page closed, and goes on beside one the test itself holds back (#4772).
runtime: 3 s
also guarded by: —
decision: new (#4772)
| `writes.spec.ts` "the wait ends as the last write a page sent is answered, and a read is none to wait for" | stays | New (#4772): what `laneRowsAsync` waits for. |
| `writes.spec.ts` "a write whose page closed is over, and one the test holds back does not hold the test" | stays | New (#4772): the two writes no answer comes to. |
