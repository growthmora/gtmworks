file: `all-conversations.spec.ts`
promise: All conversations as a person reaches it (#673): the sidebar keeps its twenty recent chats ordered by their newest message and links to the page, which lists the person's own Conversations (no Channel since #923, the seed's general channel included)
promise, newest message first, fifty at a time with "Show more", never another person's; its search reads every title, Arabic marks, tatweel and hamza seats aside, says when nothing matches, and opens the Conversation found;: the Archived list is empty while nothing is archived (#674 archives and restores).
promise: Each Conversation is its Agent's Engine session since #883, listed from the Engine.
promise: A person filters them by status and archived and orders them by tokens used (#1495): a Run the row holds reads Running, one whose record waits on a question reads Waiting on you once its read behind the list is in, the tokens are the Engine's own session figures, the order stays for them in their browser, Both adds the archived one, idle, in its own Archived part at the end, and Show keeps the filters and the order.
runtime: —
also guarded by: supabase/tests/all_conversations.sql (who reads what, the order, the pages and the search, in the database)
also guarded by; sidebar.test.mjs (the day groups by the newest message)
decision: added (#673)

## Cases

| `all-conversations.spec.ts` "A person reaches every Conversation of theirs from the sidebar, newest message first, a page at a time, and finds one by its title in Arabic" | stays | The whole path a person takes, which only the running app shows: the sidebar's order and its link, the page's first fifty and the next, the search through the server action and the database's fold, and the row that opens its Conversation. Who may read what is guarded again in `supabase/tests/all_conversations.sql`. Its sixty Conversations are Engine sessions on the lane's fake Hermes since #883. |
| `all-conversations.spec.ts` "A person filters their Conversations by status and archived, and orders them by tokens used, kept in their browser" | stays | Only the running app joins the Turns the server holds open on the Engine's socket (one running, one waiting on an approval, #1511) and the Engine's own token counts on its session list: the page draws them without waiting on the Engine and the waiting state arrives on a later draw, polled with `toPass`, never a fixed wait. The panel's own behaviour is proved in `components/conversation-filter-sort.test.tsx`. |
