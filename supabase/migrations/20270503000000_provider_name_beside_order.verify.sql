-- #940: a Provider's name is kept beside its order and its switch, every Member reads it under the order's row-level
-- security, only the Administrator names a Provider through name_provider, and the old names table and rename_provider stay for
-- the previous release.
select json_build_object(
 'name_beside_order',exists(select 1 from information_schema.columns where table_schema='public' and table_name='provider_order' and column_name='name')
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='provider_order' and column_name='ordered'),
 'order_closed',not has_table_privilege('authenticated','public.provider_order','insert') and not has_table_privilege('authenticated','public.provider_order','update')
  and has_table_privilege('authenticated','public.provider_order','select'),
 'name_signed_in_only',has_function_privilege('authenticated','public.name_provider(uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.name_provider(uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.name_provider(uuid,text,text,text)','execute'),
 'name_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.name_provider(uuid,text,text,text)'::regprocedure)
  and position('is_company_owner(c)' in pg_get_functiondef('public.name_provider(uuid,text,text,text)'::regprocedure))>0,
 'work_reads_one_row',position('provider_names' in pg_get_functiondef('public.provider_accounts_work()'::regprocedure))=0,
 'old_names_kept',to_regclass('public.provider_names') is not null and to_regprocedure('public.rename_provider(uuid,text,text,text)') is not null
);
