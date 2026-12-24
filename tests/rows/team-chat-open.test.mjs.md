file: `team-chat-open.test.mjs`
promise: How an Agent's Team chat is opened and read (#4510), on the fake Engine: an open is one read of that profile alone, with the chat's newest page in it, and neither lists every profile nor writes a name the profile already holds; a renamed Agent's profile is given its name once, a first chat is made as before, an Agent the Engine lacks is missing, and a plugin without the read is asked as before. The plugin's own part (teamchat.py), over its Python: the chat by its title, none for one archived or of an internal source, and the marked name or none.
runtime: 0.5 s
also guarded by: team-chat.spec.ts (the chat opened and read on the page); plugin-walk (the read on the pinned Engine)
decision: new (#4510)
