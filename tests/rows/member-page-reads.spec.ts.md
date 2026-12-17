file: `member-page-reads.spec.ts`
promise: A Member's Company home, from the app's production build against a stand-in for Supabase that holds every answer, checks the sign-in once, beside the reader's Companies, then asks every other read in one round, the sidebar's and the page's beside the reader's Role, and asks none of them twice, nor what the reader's Role already says; the proxy still refreshes a session whose access has run out and keeps its new tokens, and a session the auth server says has ended draws no Member page (#3672).
runtime: 6 s
also guarded by: `./ci.sh install pair-handoff` (the member page's wait through a frozen candidate, in stages)
decision: new

## Cases

| `member-page-reads.spec.ts` "a Member's Company home checks the sign-in once and asks its reads in two rounds, none of them twice (#3672)" | stays | New (#3672): the real build's render, read from the reads it sends, the proxy's included. The rounds come from when each read arrives at a stand-in that holds every answer 400 ms, so a read that waited for another arrives a hold later; on the code before #3672 it saw 4 rounds and 21 reads (the sign-in checked by the proxy and again by the page, the Agents the reader sees, their own row, the Members and the Company's work mode each read twice, and their Role asked again as two functions). No browser is opened: what is proved is the server's reads. |
| `member-page-reads.spec.ts` "a session whose access has run out is still refreshed before the page, and its new tokens are kept (#3672)" | stays | New (#3672): the proxy reads the session from its cookie rather than asking the auth server, and this keeps what it is there for: a lapsed access token refreshed once, before the page reads, and the new tokens written to the browser's cookie. |
| `member-page-reads.spec.ts` "a session the auth server says has ended draws no Member page, though its cookie still holds tokens (#3672)" | stays | New (#3672): with the proxy no longer asking the auth server, the page's own check is the one that refuses a session ended elsewhere (signed out everywhere, an account closed); it is sent to sign in. |
