file: `team-chat-reply-steps.test.mjs`
promise: An Agent's reply in a Team chat (#4530) carries the Steps its Turn made, in order and with the Turn's time, read from the Bot Chat's session with the page and no read more; a reply with no call carries none; every row that starts a Turn bounds it, so no reply shows another Turn's Steps; two replies of one Turn share no call; a Turn that began before the page keeps every Step.
promise: A stopped Turn keeps the Steps made before the stop, also where it wrote nothing, and Steps alone are no answer to a Member's message.
promise: A Step on the page is its line alone: no Routine, Task, sign-in, made Agent or sandbox mark, no profile and no detail; the question tool's call is no Step.
promise: A Step pressed opens to its own detail, found however old its reply is, with keys and tokens left out; a Step no reply holds and an Agent the reader is not shown are not found, with nothing read from the Engine for the latter, and an Engine that cannot answer says so.
runtime: 0.3 s
also guarded by: team-chat.spec.ts (the Steps in the browser and the route's refusals)
also guarded by, step-detail.test.mjs (what a Step opens to)
decision: new (#4530)
