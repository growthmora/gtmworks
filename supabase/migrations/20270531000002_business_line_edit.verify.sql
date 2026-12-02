-- #1159: a Business line edited is its own action, with its slug on the log row; its log is signed-in only and runs as the
-- owner with the Owner checked, and the log row names the slug and the name before and after. No table is added.
select json_build_object(
 'action_kept',(select position('business_line_edited' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'),
 'slug_ruled',(select position('business_line_edited' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_line_slug'),
 'signed_in_only',has_function_privilege('authenticated','public.log_business_line_edit(uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_business_line_edit(uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.log_business_line_edit(uuid,text,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_business_line_edit(uuid,text,text,text)'::regprocedure),
 'logged',position('business_line_edited' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
