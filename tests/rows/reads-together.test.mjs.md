file: `reads-together.test.mjs`
promise: The reads a page asks in the same moment are answered in one request (`GET /api/reads`), each by its own route: who is signed in, their Role and the Agents they see are asked once for them and again for the next request; a read the person may not have is refused alone, with no other Company's Role; no one signed in reads nothing; only the listed reads are taken; an answer is sent as it lands and one that breaks fails alone; its log line names each read and its time.
runtime: —
also guarded by: none
decision: new (the pages' speed)
