file: `provider-failover.spec.ts`
promise: Three ChatGPT subscriptions on the Company's Engine, Lead on ChatGPT (#621): the Owner switches the second off in Settings and the Engine takes it at once; the first has no quota left, so one message is one Turn on the Engine's chat socket (#1511) that asks the first, then the third, never the second, and the person gets one reply, with no word of the move in the page or the database; the worker logs one entry by gtmworks naming ChatGPT and ChatGPT 3, the Activity log draws it, and Settings shows the first out of quota; no token, token tail or Engine label is drawn.
promise: The next message runs on the third alone and logs nothing; once every account switched on has run out a request fails and the Engine records no move.
promise: The Conversation's messages and the Turn's end are the Engine's (#883, #1511): the Turn every account ran out on ends on the Engine's rate limit, and the chat says it is sent again at the reset (#1493).
runtime: 40 s
also guarded by: provider-switches.test.mjs (the order sent and each move copied once)
also guarded by; supabase/tests/provider_switches.sql (worker only, each move once, Members of the Company only)
also guarded by; scripts/check-engine-pool-order.py (the pinned Engine, in the install job)
decision: new

## Cases

| `provider-failover.spec.ts` "one request goes on on the next account switched on: one reply, no word of it in the chat, one entry in the log" | stays | Providers: a request that runs out of one account finishes on the next one switched on, once, and the move is logged once and never said in the chat. On the Engine since #883; a Turn's since #1511, its model calls recorded by its Engine session. |
| `provider-failover.spec.ts` "the next request runs on the account that answered and logs nothing; one with no account left logs no move" | stays | Providers: only a real move is logged; an exhausted account with nothing to move to logs none. Changed (#1511); was a Run ending out of access (no-access line): the Turn ends on the rate limit and the chat draws its retry at the reset. |
