-- #3168: the install owner's request is answered from one call, with the state, attempt and generation of the request it
-- recorded, and every read carries the install's generation, so a restore that brought an older database is told from a
-- late answer in this one. This file runs against the final schema.
select json_build_object(
 'generation_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='install_updates'
  and column_name='generation' and column_default='0' and is_nullable='NO'),
 'read_has_generation',position('generation' in pg_get_functiondef('public.install_update()'::regprocedure))>0,
 'receipt_returns_the_commit',position('json_build_object(''state'',now_state,''attempt'',now_attempt,''generation'',now_generation)' in pg_get_functiondef('public.request_install_update_receipt()'::regprocedure))>0,
 'receipt_for_signed_in_only',has_function_privilege('authenticated','public.request_install_update_receipt()','execute')
  and not has_function_privilege('anon','public.request_install_update_receipt()','execute')
  and not has_function_privilege('service_role','public.request_install_update_receipt()','execute'),
 'install_owner_only',(select bool_and(prosecdef and proconfig @> array['search_path=""'])
  from pg_proc where oid in ('public.install_update()'::regprocedure,'public.request_install_update_receipt()'::regprocedure))
);
