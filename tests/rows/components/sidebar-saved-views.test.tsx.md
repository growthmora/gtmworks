file: `components/sidebar-saved-views.test.tsx`
promise: A person saves two views of the Conversations panel under names, switches between them, renames one, updates it with the current choices and deletes the other, each choice kept in their sidebar view on the server (#3911).
runtime: —
also guarded by: sidebar-saved-views.spec.ts (the same through the whole app, across a reload)
also guarded by, sidebar.test.mjs (a saved view holds and applies every choice, a gone label or person applies the rest, at most 20)
also guarded by, sidebar-view-route.test.mjs (the server keeps saved views and drops People choices for a non-Administrator)
decision: new (#3911)
