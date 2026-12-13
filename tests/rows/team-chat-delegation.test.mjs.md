file: `team-chat-delegation.test.mjs`
promise: The Engine's row of a background delegation's result (`async_delegation_complete`) is kept out of the Team chat thread on the newest page, an older page and a page holding it alone, while the Agent's acknowledgement and final answer stay once each; a Member quoting the same words is still drawn (#3332).
promise: A chat whose newest stored row is such a result under ten minutes old is still writing; one the Agent answered, or an older one, is not.
runtime: 0.3 s
also guarded by: turn-cards.test.mjs (the same row read by the private Conversation)
decision: new (#3332)
