file: `chat-tabs-devices.spec.ts`
promise: A tab opened, moved and closed in one of a person's two signed-in browsers is so in the other, whose tab on screen stays until it is left; a browser cut off, with a tab opened on both sides, loses none (#5795).
promise: The install's row holds addresses and no title, and another person of the Company, an Administrator, has none of the tabs (#5795).
runtime: 35 s
also guarded by: components/chat-tabs.test.tsx (one device against the install's list)
also guarded by, chat-tabs.test.mjs (the rule that joins two lists)
also guarded by, supabase/tests/open_tabs.sql (row-level security, addresses only, gone with the person's place)
decision: new (#5795)

## Cases

| `chat-tabs-devices.spec.ts` "a tab opened, moved and closed on one device is so on the person's other one, whose tab on screen stays; one cut off loses none; and only addresses are kept" | stays | New (#5795): two browser contexts of one Manager over the real app, the poll and the write aborted in one of them for the cut, and the row read from the database. |
