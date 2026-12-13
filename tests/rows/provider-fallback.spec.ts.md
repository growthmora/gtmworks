file: `provider-fallback.spec.ts`
promise: Two ChatGPT subscriptions out of quota and a Claude one, Lead on ChatGPT (#622): with the Fallback model at None, which the section reads from every Agent's profile, a message asks both ChatGPT accounts and never Claude, walks no fallback, and its Turn ends on the Engine's rate limit, the chat saying once that it is sent again at the reset the Engine named (#1493, #1511)
promise; the next message, with both accounts already run out, makes no model call and the chat says once that Lead is out of access, when the usage resets and which accounts ran out (#642, #731)
promise, with the Administrator's link and nothing left waiting; the Administrator applies Claude Sonnet to every Agent (#937) after a confirmation naming the Agents written over, every profile holds it, no row keeps it, each Agent written is one Activity row, a reload reads it again from the profiles and each Agent's page shows it; the same kind of request completes on Claude once with one reply, and Activity shows one entry by gtmworks from gpt-5.5 to claude-sonnet-4-6 (#644)
promise, none for None or an exhausted fallback; an Agent the main Agent's tool makes afterwards starts with the main Agent's Fallback model, its page shows it, and it completes on it too (the worker's own path is company-profiles.test.mjs's, since the suite's worker is not self-hosted)
promise; one Agent's profile changed straight in the Engine stays changed with no loop writing it back, the section says one Agent differs, and an apply writes over it after the confirmation, logging that Agent alone; once Claude runs out as well a request asks it once, never loops, and the chat says once that it waits for the reset, also after a reload; a Manager reads it with no control and the server refuses their apply; no token is drawn.
promise: Each message is a Turn on the Engine's chat socket (#1511)
promise, its model calls and fallbacks recorded by the fake by the Conversation's Engine session; the Turn's end, when the usage resets and which accounts ran out are read from the Engine (#883)
promise, nothing stored.
runtime: 75 s
also guarded by: company-apply.test.mjs (the apply, its outcomes and its log rows)
also guarded by; fallback-model.test.mjs (the chain and the move's log)
also guarded by; provider-failover.spec.ts (the next account of the same kind first)
decision: new

## Cases

| `provider-fallback.spec.ts` "with None, a request that ran out of every ChatGPT account asks no other kind of provider and says so once" | stays | Providers: None never makes a cross-provider call, and running out ends in one plain line. Changed (#1511); was one out-of-access line for both messages: the first, which asked both accounts, now ends on the rate limit and the chat draws its retry at the reset; the second, which finds both already exhausted, still draws the out-of-access line with its reset and the accounts' names. |
| `provider-fallback.spec.ts` "an Administrator's pick of Claude Sonnet is applied to every Agent at once, each Agent's page shows it and nothing is stored" | stays | Providers: the Fallback model is applied to every Agent's profile at once, with Undo, and kept nowhere else (#937, #2705). |
| `provider-fallback.spec.ts` "with Claude Sonnet applied, the same request completes on it once, for Lead and for an Agent made later" | stays | Providers: the Fallback model completes a request once every account ran out, for existing and new Agents alike; a new Agent starts with the main Agent's (#937). On the Engine since #883; changed (#1511): each request is a Turn, and the main Agent's make is the plugin's tool called in its Turn (#1485), no longer a Run's ask. |
| `provider-fallback.spec.ts` "one Agent changed straight in the Engine stays changed, the row says it differs, and a pick writes over it" | stays | Providers: an Agent changed alone stays changed until the next pick, which writes over it (#937, #2705). |
| `provider-fallback.spec.ts` "once the Fallback model runs out too, a request asks it once, never loops, and says so once" | stays | Providers: an exhausted fallback ends the request once, with no loop and no pending reply. Changed (#1511); was one out-of-access line: the Turn ends on the rate limit and the chat draws its one retry at the reset, after a reload too. |
| `provider-fallback.spec.ts` "a Manager reads the Fallback model with no control, and cannot apply one" | stays | Permissions: only an Administrator applies the Fallback model. |
