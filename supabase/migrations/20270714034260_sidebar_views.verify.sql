-- #3426: each person's sidebar view, read and written by its two functions alone, as the signed-in Member for their own
-- row. This file runs against the final schema.
select json_build_object(
 'table',to_regclass('public.sidebar_views') is not null,
 'guarded',(select relrowsecurity from pg_class where oid='public.sidebar_views'::regclass)
  and not has_table_privilege('authenticated','public.sidebar_views','select')
  and not has_table_privilege('anon','public.sidebar_views','select'),
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.sidebar_view(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.sidebar_view(uuid)','execute')
  and not has_function_privilege('anon','public.sidebar_view(uuid)','execute'),
 'write_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.set_sidebar_view(uuid,jsonb)'::regprocedure)
  and has_function_privilege('authenticated','public.set_sidebar_view(uuid,jsonb)','execute')
  and not has_function_privilege('anon','public.set_sidebar_view(uuid,jsonb)','execute')
);
