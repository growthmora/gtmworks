file: `chats-home.test.mjs`
promise: Where a Company's address leads (#4510): only `/c/<slug>` and its Chats are sent on, to the main Agent's Team chat or the first Agent the reader sees, by one read of their own session; no Agent, no such Company for them or no answer leaves it to the Company's page.
runtime: 0.1 s
also guarded by: frame.spec.ts (another Company opened from Chats lands on its own Team chat)
decision: new (#4510)
