file: `sidebar-days.spec.ts`
promise: Group by day shows the Conversations panel's Today, Yesterday, This week, This month and Older groups in order, with each Conversation under its day (#3907).
runtime: 1 min
also guarded by: sidebar.test.mjs (the day groups across a week's and a month's turn and the locale's week start)
decision: new (#3907)

## Cases

| `sidebar-days.spec.ts` "Group by day shows Today, Yesterday, This week, This month and Older in order, with each Conversation under its day" | stays | New (#3907): the panel draws Today, Yesterday, This week, This month and Older with the English locale's Sunday week, and each seeded Conversation sits in its day. |
