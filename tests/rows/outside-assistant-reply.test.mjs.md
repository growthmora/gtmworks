file: `outside-assistant-reply.test.mjs`
promise: The reply an Outside assistant's wait hands over is the reply of the Turn that ended (#2136): with no Turn followed the newest reply answers; a Turn is answered by its own person's message's reply, found by its Run or its Engine row; a Turn that took a message and has no reply of its own gets none, never an earlier Turn's stopped one, and one whose message is not on the page is unbound with no reply, as when a carried steer was refused or a submission lost; stopped and cut are kept apart; a steered Turn is answered by the reply under its steer, not the empty steered message before it.
promise: A Turn that ended with nothing to say is told as that, never as unanswered nor by an earlier Turn's reply (#4679).
runtime: 0.1 s
also guarded by: outside-assistant-mcp.spec.ts (the same wait over `/mcp`)
decision: new (#2136)
