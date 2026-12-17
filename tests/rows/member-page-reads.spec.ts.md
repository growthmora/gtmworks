file: `member-page-reads.spec.ts`
promise: A Member's Company home, from the app's production build against a stand-in for Supabase that holds every answer, asks its reads in two rounds after the sign-in check, the sidebar's and the page's beside the reader's Role, and asks none of them twice, nor what the reader's Role already says (#3672).
runtime: 6 s
also guarded by: `./ci.sh install pair-handoff` (the member page's wait through a frozen candidate, in stages)
decision: new

## Cases

| `member-page-reads.spec.ts` "a Member's Company home asks its reads in two rounds after the sign-in check, and none of them twice (#3672)" | stays | New (#3672): the real build's render, read from the reads it sends. The rounds come from when each read arrives at a stand-in that holds every answer 400 ms, so a read that waited for another arrives a hold later; on the code before #3672 it saw 4 rounds and 21 reads (the Agents the reader sees, their own row, the Members and the Company's work mode each read twice, and their Role asked again as two functions). No browser is opened: what is proved is the server's reads. |
