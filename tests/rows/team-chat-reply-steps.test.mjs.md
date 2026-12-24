file: `team-chat-reply-steps.test.mjs`
promise: An Agent's reply in a Team chat (#4530) carries the Steps its Turn made, in order and with the Turn's time, read from the Bot Chat's session with the page and no read more; a reply with no call carries none; every row that starts a Turn bounds it, so no reply shows another Turn's Steps; two replies of one Turn share no call; a Turn that began before the page keeps every Step.
promise: A stopped Turn keeps the Steps made before the stop, also where it wrote nothing, and Steps alone are no answer to a Member's message.
promise: A Step on the page carries no profile and no detail; the question tool's call is no Step.
promise: What a Turn's calls made (a Routine, a Task, an Agent, an App that waits for a sign-in) is named for whoever reads the page (#4651): an Agent the reader is not shown has no card and names nothing, only an Administrator is offered a sign-in, a Viewer gets no line whose way is a settings page they cannot open, a Task whose Agent cannot be told is left out, no profile leaves the server, and a page with nothing made reads nothing more.
promise: A Step pressed opens to its own detail, found however old its reply is, with keys and tokens left out; a Step no reply holds and an Agent the reader is not shown are not found, with nothing read from the Engine for the latter, and an Engine that cannot answer says so.
runtime: 0.3 s
also guarded by: team-chat.spec.ts (the Steps in the browser and the route's refusals)
also guarded by, step-detail.test.mjs (what a Step opens to)
decision: new (#4530)
decision, extended (#4651): the Step that dropped what its call made is replaced by one that names it for its reader
