-- #4202: the Numbers layout is read by the Company's Administrators and Managers and written by its function alone.
select json_build_object(
 'table',to_regclass('public.numbers_layouts') is not null,
 'rls',(select relrowsecurity from pg_class where oid='public.numbers_layouts'::regclass),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='numbers_layouts' and policyname='numbers_layouts_read' and cmd='SELECT' and qual like '%can_manage_company(company_id)%'),
 'no_direct_writes',has_table_privilege('authenticated','public.numbers_layouts','select')
  and not has_table_privilege('authenticated','public.numbers_layouts','insert')
  and not has_table_privilege('authenticated','public.numbers_layouts','update')
  and not has_table_privilege('authenticated','public.numbers_layouts','delete')
  and not has_table_privilege('anon','public.numbers_layouts','select'),
 'write',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.set_numbers_layout(uuid,text[],text[],bigint)'::regprocedure)
  and has_function_privilege('authenticated','public.set_numbers_layout(uuid,text[],text[],bigint)','execute')
  and not has_function_privilege('anon','public.set_numbers_layout(uuid,text[],text[],bigint)','execute')
);
