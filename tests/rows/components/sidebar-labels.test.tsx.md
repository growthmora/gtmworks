file: `components/sidebar-labels.test.tsx`
promise: A person makes, marks, groups, filters, renames and deletes their own coloured labels from the Conversations panel, and a row shows its labels as small coloured marks (#3908).
runtime: —
also guarded by: conversation-labels.spec.ts (the same through the whole app, kept on the server and after a reload)
also guarded by, sidebar.test.mjs (Group by label and Filter by labels arrangement)
decision: new (#3908)
