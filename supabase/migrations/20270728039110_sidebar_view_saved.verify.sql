-- #3911: the sidebar view accepts up to 20 saved Conversations views, each with its id, name and choices (Then by
-- included, #3910), refuses a saved view that is malformed or beyond 20, and keeps #3910's Then by and folded inner
-- groups.
select json_build_object(
 'saved_field',position('if part=''saved''' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'saved_limit',position('jsonb_array_length(value)>20' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'saved_name',position('char_length(entry->>''name'') not between 1 and 60' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'labels_still_kept',position('"conversations":{"labels":null}' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'rows_choices',position('"rows":["one","two"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'status_group',position('"group":["day","status","agent","person","project","none"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'then_still_kept',position('"labels","then","folded"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0
);
