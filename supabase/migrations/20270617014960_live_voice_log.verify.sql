-- #1496: the live voice switch is its own two actions; its log is signed-in only and runs as the owner with the
-- Administrator checked, and the log row carries the action. No table is added.
select json_build_object(
 'actions_kept',(select position('live_voice_off' in pg_get_constraintdef(oid))>0 and position('skill_hub_removed' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'),
 'values_ruled',(select position('live_voice_on' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_values'),
 'signed_in_only',has_function_privilege('authenticated','public.log_live_voice(uuid,boolean)','execute')
  and not has_function_privilege('anon','public.log_live_voice(uuid,boolean)','execute')
  and not has_function_privilege('service_role','public.log_live_voice(uuid,boolean)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_live_voice(uuid,boolean)'::regprocedure),
 'logged',position('live_voice_on' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
