file: `components/app-sign-in.test.tsx`
promise: The Owner's sign-in to an app for one Agent, as the connect card and Connected tools run it (#203, #204, #330): a connect that never answers ends at its request's deadline as failed, with the sign-in cancelled and its window closed; a waiting answer is polled again, and a sign-in that connects after waiting settles as connected with nothing cancelled; a caller that has already stopped settles at once, and one still waiting at fifteen minutes settles then, its last wait and poll cut to the time left.
promise: An app that signs in only with the install's own client opens its own page, never a window (#914).
promise: With another Agent signed in to the App (#4487) the server is asked first: an answer of connected opens no window, a vendor's page opens one after the answer, and a browser that blocks that one is told so with the sign-in cancelled, the next press opening it first.
promise: An App with no browser sign-in, from the catalogue or a server a person added, never opens a window: it connects at the press, says it failed, or opens its own page for its token (#4517).
promise: A lost poll is asked again for two minutes before it is told as a failure and the sign-in cancelled; one the server refuses ends it at once.
runtime: 0.2 s
also guarded by: connect-card.spec.ts and connected-tools.spec.ts (a sign-in that connects, through the server)
decision: new
