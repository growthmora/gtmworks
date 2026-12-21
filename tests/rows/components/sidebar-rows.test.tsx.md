file: `components/sidebar-rows.test.tsx`
promise: The Conversations panel's Rows choice is One line by default and Two lines when chosen, and with Two lines the Engine session list's preview sits under the title, muted and in its own direction (#3906).
runtime: —
also guarded by: sidebar-rows.spec.ts (the same through the whole app, stored on the server, in both densities)
also guarded by, sidebar.test.mjs (the view accepts Rows one or two)
decision: new (#3906)
