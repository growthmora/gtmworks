file: `team-chat-news.test.mjs`
promise: When an Agent's team chat holds something new for a reader (#1028): the Bot Chat is found in its profile's session list on the fake Engine (none before it is made, empty once made, then its last message's time and count)
promise, only by its own title; a chat is new when its last message is newer than the reader's last open or they never opened it, and never when it holds no message, has no time, or the list does not hold it.
runtime: 0.2 s
also guarded by: team-chat-team.spec.ts (the mark in the sidebar)
decision: new (#1028)
