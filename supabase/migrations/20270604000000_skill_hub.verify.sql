-- #1259: a hub Skill installed, updated or removed is its own action, with the Skill's name on its own column; its log is
-- signed-in only and runs as the owner with the Administrator checked, and the log row names the Skill and who it was for.
-- No table is added.
select json_build_object(
 'actions_kept',(select position('skill_hub_removed' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'),
 'skill_ruled',(select position('skill_hub_installed' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_skill'),
 'values_ruled',(select position('skill_hub_updated' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_values'),
 'signed_in_only',has_function_privilege('authenticated','public.log_skill_hub(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_skill_hub(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.log_skill_hub(uuid,uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_skill_hub(uuid,uuid,text,text)'::regprocedure),
 'logged',position('skill_hub_installed' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
