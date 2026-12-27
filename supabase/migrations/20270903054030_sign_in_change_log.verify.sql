-- #5403: only the server writes who changed a saved sign-in, as the owner of the function, and an Administrator alone as the person.
select json_build_object(
 'server_only',has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'),
 'runs_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f),
 'administrator_only',(select position('m.role=''owner''' in pg_get_functiondef(f))>0),
 'one_press_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_sign_in_change')
) from (select 'public.log_sign_in_change(uuid,uuid,text,text,uuid)'::regprocedure as f) made;
