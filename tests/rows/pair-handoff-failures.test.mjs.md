file: `pair-handoff-failures.test.mjs`
promise: The pair handoff proof judges twenty cases, slow, unready, mismatched and dead candidates at five boundaries, each placed by the times recorded against the routing's own commit (#3526).
promise; before the commit, a gate or a last look that passed a failed candidate, or a request that reached a candidate never routed, fails (#3526).
promise; from the commit, a route back that never came, was not confirmed, came over five seconds after the fault, met a refusing Plan board gate or a readable denied board fails (#3526).
promise; a visit served a pair not verified at its time, or another Add-on, fails (#3526).
promise; in the work in flight an unanswered read, a write whose bytes went out on two attempts, or an acknowledged write not stored or stored twice fails, while an attempt that sent nothing is no second sending and an attempt of unknown bytes that could be one is inconclusive (#3526).
promise; a fault off its boundary, a case with no Turn, board stream or Conversation stream in flight through it, a routing to the candidate no request was seen sent through, a candidate that served no visit before it failed after an acknowledged write, or a part not observed stays inconclusive, never a pass (#3526).
promise; a candidate that stops answering with no request seen tried on it and answered by A, an Add-on identity not observed, or a held write never seen reaching the candidate is inconclusive, while a mismatched candidate that keeps answering needs no failover (#3526).
promise; an acknowledgement is a 200 the tab saw finish: a body cut off mid-answer acknowledges nothing, whatever was stored, and a known wrong route still fails first; every observation judged by such an answer is defined by the format that records it, so older evidence certifies none of them (#3526).
promise; a candidate-acknowledged choice kept after the route back (#3652): the tab's later press aims at a third value distinct from the acknowledged one and the value before it; an unknown outcome (one 200 whose body was not seen whole, sent once to the candidate) may read back either allowed choice, a whole 200 accepts only the later choice, a 502/504/no answer accepts only the acknowledged one, a value from before the acknowledged write, a third value or a line naming another process is lost, and no gateway line or choice not read is inconclusive.
promise; a B-era tab's write is answered by B or by nobody: bytes sent to A fail as a mixed pair, never count as a supersession (#3526).
promise; a write begun before the fault counts in the work in flight only when it reached the candidate and fails when it was sent again to A, while whether it was in flight on the candidate at the fault is judged apart and stays inconclusive unless its bytes are seen reaching the candidate before the fault (#3526).
promise; evidence formats are placed by the order they came, not by their ticket's number: #3561's evidence certifies none of the matrix, and #3526's branch before it took in #3561 certifies neither #3561's owner-read correlation nor the matrix as judged now (#3526).
runtime: 0.1 s
also guarded by: —
decision: new
