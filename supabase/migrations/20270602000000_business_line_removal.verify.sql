-- #1160: a Business line removed is its own action, with its slug on the log row; its check and its log are signed-in only
-- and run as the owner with the Administrator checked, and the log row names the slug and the name it had. No table is added.
select json_build_object(
 'action_kept',(select position('business_line_removed' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'),
 'slug_ruled',(select position('business_line_removed' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_line_slug'),
 'signed_in_only',has_function_privilege('authenticated','public.log_business_line_removal(uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_business_line_removal(uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.log_business_line_removal(uuid,text,text)','execute')
  and has_function_privilege('authenticated','public.check_business_line_removal(uuid)','execute')
  and not has_function_privilege('anon','public.check_business_line_removal(uuid)','execute')
  and not has_function_privilege('service_role','public.check_business_line_removal(uuid)','execute'),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0)
  from pg_proc where oid in ('public.log_business_line_removal(uuid,text,text)'::regprocedure,'public.check_business_line_removal(uuid)'::regprocedure)),
 'logged',position('business_line_removed' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
