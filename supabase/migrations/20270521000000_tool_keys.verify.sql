-- #1132: a tool's key entered, replaced or removed is its own action, named by its key; its writer is signed-in only and
-- run as the owner with the Owner and the name checked, and the log carries the key's name. No table is added.
select json_build_object(
 'actions_kept',(select position('tool_key_entered' in d)>0 and position('tool_key_replaced' in d)>0 and position('tool_key_removed' in d)>0
  from (select pg_get_constraintdef(oid) d from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check') x),
 'names_ruled',position('tool_key_removed' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_env_names'))>0,
 'signed_in_only',has_function_privilege('authenticated','public.record_tool_key_change(uuid,text,text)','execute')
  and not has_function_privilege('anon','public.record_tool_key_change(uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.record_tool_key_change(uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.record_tool_key_change(uuid,text,text)'::regprocedure),
 'logged',position('tool_key_entered' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
