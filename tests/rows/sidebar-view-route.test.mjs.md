file: `sidebar-view-route.test.mjs`
promise: The sidebar view one browser keeps is the view the same person reads on a second browser; a view is kept whole with only the choices the sidebar knows, and Reset view keeps nothing and reads the default (#3426).
promise: Each person keeps their own view, a Member of another Company keeps and reads none, a signed-out request is refused, a page drawn for another person than the one signed in now keeps and reads nothing, and a read or save the database cannot answer says so (#3426).
runtime: 0.3 s
also guarded by: sidebar-view.spec.ts (the same person on a second browser, through the whole app)
also guarded by, supabase/tests/sidebar_views.sql (the two functions keep each Member's own row)
decision: new (#3426)
