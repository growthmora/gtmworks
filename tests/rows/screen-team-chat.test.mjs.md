file: `screen-team-chat.test.mjs`
promise: What an Agent's Team chat is drawn from is one read, which `GET /api/screens/team-chat` answers (#5785): each Role the chat and the Agent's details, with a composer and the shelf for whoever may use them; a signed-out reader sent to sign in with the way back, a removed Member sent where they are told so, a person of another Company and an address of no Agent they see "not found"; a read that failed is 503, and a chat that could not be read is the screen's own to say.
promise: The page has the chat while its Agent's details are still on their way (#4171, #5785).
promise: Every value of the read is one JSON carries unchanged, whatever kind of message, card or Step the chat draws (#5785).
runtime: 1 s
also guarded by: team-chat.spec.ts and agent-details-button.spec.ts (the page drawn from the read), route-permissions.test.mjs (a screen's route answers through lib/screen-answer.ts)
decision: new (#5785)
