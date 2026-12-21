-- #3910: sidebar_view_fits accepts Then by and folded inner groups, and sidebar_view_kept drops Then by Person and a
-- Then by that matches the Group it became for a non-Administrator.
select json_build_object(
 'then_field',position('"group","then"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'folded_field',position('"labels","folded"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'then_choices',position('"then":["day","status","agent","person","project","none"]' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'folded_list',position('"folded":null' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'read_drops_then_person',position('''then''=''person''' in pg_get_functiondef('public.sidebar_view_kept(uuid)'::regprocedure))>0,
 'read_drops_then_match',position('"then":"none"' in pg_get_functiondef('public.sidebar_view_kept(uuid)'::regprocedure))>0
);
