file: `team-chat-search.test.mjs`
promise: The one search box finds the words said in Team chats (#5082), through its own server action over the fake Engine: a Member's words and the Agent's, for another Member who may read that chat, each under the number the chat's page draws it, with who said it and the words round the match.
promise: A Team chat of an Agent the person is not shown, or no longer is, is neither found nor asked for; another person's private Conversation is never found; a tool's output, a call, the Engine's own notes, a file's name and a cited reply are not what was said.
promise: Up to four messages of a chat, one of each chat in turn, eight in all; an Agent whose Engine does not answer leaves the rest in place and says so, and a plugin from before it is told as older, not as failed; with 20 Agents one search is one request to the Engine, which names no Agent the person is not shown (#5465), and with a plugin from before that a few profiles are asked at a time, those that do not answer holding back no other.
runtime: 1 s
also guarded by: plugin-session-search.test.mjs (what the plugin finds in a chat), scripts/plugin-walk.mjs and scripts/check-engine-store.py (the same on the pinned Engine), conversation-search.test.mjs (the person's own Conversations), team-chat-search.spec.ts (the whole path)
decision: new (#5082)
