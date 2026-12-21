file: `hermes-session-import.test.mjs`
promise: The pinned Engine's management route POST /api/sessions/import writes whole past sessions with their messages and no model (#3921): a fixed id skips on retry, a session titled Bot Chat is the profile's canonical Team chat, and a Run on the imported session is accepted.
runtime: 0.1 s
also guarded by: demo-seed.spec.ts (the seed's imported Team chat and private Conversations)
decision: new (#3921)
