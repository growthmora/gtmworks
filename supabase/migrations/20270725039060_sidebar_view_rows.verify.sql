-- #3906: the sidebar view keeps Rows one or two, and an unknown rows choice is still refused.
select json_build_object(
 'rows_field',position('"sort","group","rows","unread"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'rows_choices',position('"rows":["one","two"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'status_still_kept',position('"group":["day","status","agent","person","project","none"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
);
