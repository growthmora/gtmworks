file: `components/sidebar-people.test.tsx`
promise: Only an Administrator is offered People and Group by Person in the Conversations panel, and a stored person choice does not change a non-Administrator's list (#3904).
runtime: —
also guarded by: sidebar-people.spec.ts (the same through the whole app)
also guarded by, sidebar-view-route.test.mjs (the stored view read on the server)
decision: new (#3904)
