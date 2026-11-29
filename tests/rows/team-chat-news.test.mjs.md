| `team-chat-news.test.mjs` | When an Agent's team chat holds something new for a reader (#1028): the Bot Chat is found in its profile's session list on the fake Engine (none before it is made, empty once made, then its last message's time and count), only by its own title; a chat is new when its last message is newer than the reader's last open or they never opened it, and never when it holds no message, has no time, or the list does not hold it. | 0.2 s | team-chat-team.spec.ts (the mark in the sidebar) | new (#1028) |

## Cases

| `team-chat-news.test.mjs` "the Bot Chat is found in its profile's session list, with its last activity and how many messages it holds" | stays | New (#1028): the one read the sidebar already makes carries the time it marks from; only lib/engine/bot-chat.mjs knows which row is the Bot Chat. |
| `team-chat-news.test.mjs` "a team chat is new for a reader when its last message is newer than their last open, or they never opened it" | stays | New (#1028): the rule alone, over every case a list read and an open can give. |
