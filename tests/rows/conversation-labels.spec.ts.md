file: `conversation-labels.spec.ts`
promise: A person makes a coloured label, puts two Conversations under it from the row's ⋯ and right-click menus, sees the small coloured marks, groups and filters by it in the view menu, and reloads to the same view, marks and server rows (#3908).
runtime: 1 min
also guarded by: sidebar.test.mjs (Group by label and Filter by labels arrangement, a Conversation under two labels in both groups)
also guarded by, components/sidebar-labels.test.tsx (the same in the component, with rename and delete)
also guarded by, conversation-labels-route.test.mjs (each person's own labels and marks on the server)
also guarded by; supabase/tests/conversation_labels.sql (the functions and tables as the database)
decision: new (#3908)

## Cases

| `conversation-labels.spec.ts` "a person makes a label, labels two Conversations, groups and filters by it, and reloads to the same" | stays | New (#3908): a label is made with a face colour from the first row's ⋯ menu and checked, the second row is labelled from its right-click menu, both show their coloured mark, Group by label puts them under the label and the third under No label, Filter by labels keeps them and says one hidden, the server holds the label, two marks and the view, and a reload draws the same. |
