file: `screen-frame.test.mjs`
promise: The frame around every screen of a Company (the rail, the panel with its Agents and chats, the counts and the Company's look) is drawn from one read, which `GET /api/screens/frame` answers and the layout calls (#5783): each Role its own, a signed-out reader sent to sign in with the way back, a removed Member and a person of another Company answered as the page did, a read that failed 503, and every value one JSON carries unchanged.
runtime: 0.6 s
also guarded by: sidebar-*.spec.ts through both doors (the frame drawn from the read), route-permissions.test.mjs
decision: new (#5783)
