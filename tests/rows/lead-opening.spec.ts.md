file: `lead-opening.spec.ts`
promise: On the app (#434): a Company with no model shows the #422 notice and Lead opens nothing; once a key is there, the Owner opening Lead finds the first Conversation with Lead's message already in it (it manages the team, then what the Company sells, to whom and the goal now)
promise, in English for an English Owner and in Egyptian Arabic for an Arabic one; a reload, Lead's chat again and a new sign-in open nothing more and go back to it until the Owner answers; the Owner's answer is met with the first Agent to make and the "Make it" chips, and "Make it" makes it; answered, Lead's chat is an empty chat again.
promise: Since #883 the opened Conversation is marked on its row and the Owner's answer is its Engine session's first message, a Turn on the Engine's chat socket since #1511, which carries no opening instructions or history; making the Agent from "Make it" was the old record's tool call (spec #926 takes Lead's tools on).
runtime: —
also guarded by: supabase/tests/lead_opening.sql (once per Company, Owner only, into first run's Conversation)
decision: new (#434)

## Cases

| `lead-opening.spec.ts` "without a model the notice shows and nothing opens; once a key is there, Lead has opened the first Conversation, in English, and only once" | stays | A journey across the Engine and the database: only the whole app reads the Company's model from the Engine, writes the opening once and moves the Owner to it. The opening is marked on the row since #883. |
| `lead-opening.spec.ts` "the Owner's answer is met with the first Agent to make and the Make it chips, and the answered opening leaves Lead's chat empty" | stays | The answer's question goes through the Engine and is answered from the page. On the Engine since #883; "Make it" now only answers the question, as making the Agent from a Conversation Run was the old record's. Changed (#1511): the answer is a Turn on the Engine's chat socket on Lead's profile, its question the Engine's clarify; the part that proved the Run was told the opening as its history and to propose the first Agents is removed, as a Turn takes no instructions or history of gtmworks's (a known gap of the socket). |
| `lead-opening.spec.ts` "an Owner whose stored language was Arabic finds the opening in English, in a Company that had its key from the start" | stays | The Owner's language is read on the server from their account when the opening is written. Since #3700 one English, dark test (ADR 0070). |
