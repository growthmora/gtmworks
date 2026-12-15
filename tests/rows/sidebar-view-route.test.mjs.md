file: `sidebar-view-route.test.mjs`
promise: The sidebar view one browser keeps is the view the same person reads on a second browser; a view is kept whole with only the choices the sidebar knows, and Reset view keeps nothing of the view and reads the default (#3426).
promise: Each person keeps their own view, a Member of another Company keeps and reads none, a signed-out request is refused, a page drawn for another person than the one signed in now keeps and reads nothing, and a read or save the database cannot answer says so (#3426).
promise: Two browsers of one person never put back each other's older choices: a save names the revision it was built on, and one over an older revision is answered 409 with the view kept now, on which both changes are then kept together; a Reset view from an older revision is refused the same way (#3489).
runtime: 0.3 s
also guarded by: sidebar-view.spec.ts (the same person on a second browser, through the whole app)
also guarded by, supabase/tests/sidebar_views.sql (the two functions keep each Member's own row)
also guarded by, supabase/tests/sidebar_view_revision.sql (a write over an older revision changes nothing; only the sidebar's own choices are kept)
decision: new (#3426)
