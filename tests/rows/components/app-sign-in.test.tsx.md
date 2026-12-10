file: `components/app-sign-in.test.tsx`
promise: The Owner's sign-in to an app for one Agent, as the connect card and Connected tools run it (#203, #204, #330): a connect that never answers and a poll whose answer's body never arrives each end at their request's deadline as failed, with the sign-in cancelled and its window closed; a waiting answer is polled again, and a sign-in that connects after waiting settles as connected with nothing cancelled; a caller that has already stopped settles at once, and one still waiting at fifteen minutes settles then, its last wait and poll cut to the time left.
promise: An app that signs in only with the install's own client opens its own page, never a window (#914).
runtime: 0.2 s
also guarded by: connect-card.spec.ts and connected-tools.spec.ts (a sign-in that connects, through the server)
decision: new
