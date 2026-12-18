file: `channels-off.spec.ts`
promise: Channels are switched off (#922, spec #921): in RS Learning, worked as a team, whose database still holds the general channel, the Owner's and a Manager's sidebar has no Channels group, no New channel button and no link to a channel, and the composer's "+" menu has no New channel; an old Channel address, with or without `?new=channel`, opens the Company's Conversations page with no error, and `?new=channel` elsewhere opens its page with no dialog; the former Channel API route and a Channel file's route answer 404 and write nothing.
promise: Nothing a person reads lists, counts or names a Channel (#923): with a Channel message and an archived team channel in the database, All conversations, its search and its Archived list hold no Channel row; an item of each Channel kind (a mention, a question, a handed step, a permission request)
promise, which waiting_list no longer returns (#1093)
promise, is neither in the "Waiting on you" column, nor in the sidebar's count, nor on Numbers (the Good morning card, which no Conversation draws since #883, reads the same filtered items: components/approval-queue.test.tsx)
promise; dictation and an Agent's face refuse a Channel as any unknown place, a Conversation's face answers, and the steps route is gone; a log row about a Channel reads in English and Arabic, with no link.
runtime: —
also guarded by: components/plus-menu-items.test.tsx (no Role's menu has New channel)
also guarded by, components/sidebar-live.test.tsx (the poll carries no channels)
also guarded by, components/approval-queue.test.tsx (each Channel kind left out)
also guarded by, agent-face-states.test.mjs (a Channel failure names no place)
decision: new (#922)
decision, extended (#923)

## Cases

| `channels-off.spec.ts` "a team's sidebar has no Channels group and no New channel button, and the "+" menu has no New channel" | stays | What two Roles of a team Company see through the server (#922): the sidebar the Shell draws from the database, and the "+" menu, with no Channel part for the Owner or a Manager. |
| `channels-off.spec.ts` "an old Channel address opens the Conversations page, and the New channel address opens its page with no dialog" | stays | Navigation through the server (#922): the redirect of every old Channel address and a page opened with `?new=channel`. |
| `channels-off.spec.ts` "the former Channel API route and a Channel file's route are not found" | stays | Routes through the server (#922): both answer 404, and nothing reaches the Channel tables, which stay. |
| `channels-off.spec.ts` "All conversations, its search and its Archived list hold no Channel, though the database holds Channels with messages" | stays | What the Owner reads through the server (#923): the list, its search and its Archived list, from a database whose Channels have messages. |
| `channels-off.spec.ts` "an item of each Channel kind, written straight into the database, is neither listed nor counted in Waiting on you" | stays | The database and the reader together (#923): waiting_list no longer returns each Channel kind (#1093), and the page, the sidebar's poll and Numbers leave every one out. |
| `channels-off.spec.ts` "the routes for dictation and an Agent's face refuse a Channel as any unknown place, and the steps route is gone" | stays | Routes through the server (#923): a Channel is refused as any unknown place, and a Conversation still answers. |
| `channels-off.spec.ts` "a log row written earlier about a Channel reads in words and links nowhere" | stays | The Activity log through the server (#923): a row the log already holds about a Channel reads in words, in English and Arabic, with no link. Since #3700 one English, dark test (ADR 0070). |
