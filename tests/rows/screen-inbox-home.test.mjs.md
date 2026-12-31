file: `screen-inbox-home.test.mjs`
promise: The Inbox and Home are each drawn from one read, which `GET /api/screens/inbox` and `home` answer (#5790): each Role as itself, the reader's own rows, questions and decided items; a signed-out reader sent to sign in with the way back, a removed Member sent where they are told so, a person of another Company "not found"; a read that failed is 503, and a list that alone failed is said unread.
promise: Where an address of a Company leads is one read too, which `GET /api/screens/section` answers (#5790): each old section's new place, Usage for those who may see it, Chats and Work where they open, and "not found" for one that is gone.
promise: Every value of each read is one JSON carries unchanged (#5790).
runtime: 0.6 s
also guarded by: conversation-inbox.spec.ts, home-agents.spec.ts (the pages drawn from the reads), route-permissions.test.mjs (a screen's route answers through lib/screen-answer.ts)
decision: new (#5790)
