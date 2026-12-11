file: `team-chat-team.spec.ts`
promise: An Agent's team chat for a whole team (#1028, spec #1017): a Member not shown the Agent finds no entry, a page that is not found and routes that answer 404, and no chat is made for them; two messages sent at the same moment show at once to their senders and are answered one after the other, the second turn starting only once the first ended, each reply after its own message in the Engine's session; the sidebar's entry is marked for a Member when another wrote since they last opened it, never for the chat open now, not cleared by a prefetch of its link, and gone when they open it and staying gone; the entry, the page and All conversations offer no archive, rename or delete; a Member removed from the Company keeps their name over their earlier messages.
promise; the first turn's reply is drawn once on every page, a read-only third Member's included, while the second turn is still open: a finished turn's live words go once the session holds its reply, whatever turn is queued behind it (#2695).
runtime: 90 s
also guarded by: team-chat.spec.ts (one Member's path and the Viewer)
also guarded by, team-chat-news.test.mjs (the mark's rule)
also guarded by, supabase/tests/team_chat_opens.sql (who keeps an open, and a removed Member's name read through the writer's row)
decision: new (#1028)
decision, extended (#2695)

## Cases

| `team-chat-team.spec.ts` "a Member who is not shown the Agent finds no team chat for it, on the page and on its routes" | stays | New (#1028): a Manager without access to a hidden Agent; the Owner, who is shown it, has its chat. |
| `team-chat-team.spec.ts` "two messages sent at the same moment are answered one after the other, each turn whole" | stays | New (#1028): two senders at once on held Runs; the queue order and each turn whole in the session, and both names after a reload. |
| `team-chat-team.spec.ts` "the entry is marked when another Member wrote since the reader last opened the chat, and the mark goes when they open it" | stays | New (#1028): the mark from the sidebar's own reads, gone on open, and not back after two polls and a reload. |
| `team-chat-team.spec.ts` "the team chat offers no archive, rename or delete" | stays | New (#1028): no menu on the entry, no such button on the page, and the chat is none of the person's Conversations. |
| `team-chat-team.spec.ts` "a Member removed from the Company still has their name over their earlier messages" | stays | New (#1028): the membership removed as Settings removes it; the name is still read through the writer's row. |
