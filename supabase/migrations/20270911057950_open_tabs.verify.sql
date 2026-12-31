-- #5795: a person's open tabs, read and written by two functions alone, as the signed-in Member for their own row, and gone
-- with their place in the Company.
select json_build_object(
 'guarded',(select relrowsecurity from pg_class where oid='public.open_tabs'::regclass)
  and not has_table_privilege('authenticated','public.open_tabs','select')
  and not has_table_privilege('anon','public.open_tabs','select')
  and not has_table_privilege('service_role','public.open_tabs','select'),
 'read_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.open_tabs_kept(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.open_tabs_kept(uuid)','execute')
  and not has_function_privilege('anon','public.open_tabs_kept(uuid)','execute'),
 'write_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.keep_open_tabs(uuid,uuid,uuid,text[])'::regprocedure)
  and has_function_privilege('authenticated','public.keep_open_tabs(uuid,uuid,uuid,text[])','execute')
  and not has_function_privilege('anon','public.keep_open_tabs(uuid,uuid,uuid,text[])','execute'),
 'gone_with_place',exists(select 1 from pg_trigger where tgrelid='public.members'::regclass and tgname='member_ends_tabs' and tgenabled='O')
);
