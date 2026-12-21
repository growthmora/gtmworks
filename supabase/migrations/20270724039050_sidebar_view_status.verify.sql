-- #3905: the sidebar view keeps Group by status, and an unknown group is still refused.
select json_build_object(
 'status_group',position('"group":["day","status","agent","person","project","none"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'people_still_kept',position('"everyone","people"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
);
