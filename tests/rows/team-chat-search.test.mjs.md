file: `team-chat-search.test.mjs`
promise: The one search box finds the words said in Team chats (#5082), through its own server action over the fake Engine: a Member's words and the Agent's, for another Member who may read that chat, each under the number the chat's page draws it, with who said it and the words round the match.
promise: A Team chat of an Agent the person is not shown, or no longer is, is neither found nor asked for; another person's private Conversation is never found; a tool's output, a call, the Engine's own notes, a file's name and a cited reply are not what was said.
promise: Up to four messages of a chat, one of each chat in turn, eight in all; an Agent whose Engine does not answer, or a plugin from before it, leaves the rest in place and says so; a few profiles are asked at a time, and none once an Engine that answers nothing has been waited on for a whole request.
runtime: 1 s
also guarded by: plugin-session-search.test.mjs (what the plugin finds in a chat), scripts/plugin-walk.mjs and scripts/check-engine-store.py (the same on the pinned Engine), conversation-search.test.mjs (the person's own Conversations), team-chat-search.spec.ts (the whole path)
decision: new (#5082)
