-- #99206 (lab): Today's read is a signed-in Member's, runs as them, and holds its three parts.
select json_build_object(
 'members_only',has_function_privilege('authenticated','public.today_read(text)','execute') and not has_function_privilege('anon','public.today_read(text)','execute'),
 'as_the_reader',(select not prosecdef from pg_proc where oid='public.today_read(text)'::regprocedure),
 'three_parts',(select prosrc like '%brand_read%posts_read%results_read%' from pg_proc where oid='public.today_read(text)'::regprocedure),
 'fixed_path',(select proconfig::text like '%search_path%' from pg_proc where oid='public.today_read(text)'::regprocedure)
);
