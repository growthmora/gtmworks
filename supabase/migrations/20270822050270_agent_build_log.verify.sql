-- #5027: only the server writes who allowed or refused a build, as the owner of the function, and a Viewer never as the person.
select json_build_object(
 'server_only',has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'),
 'source_taken',exists(select 1 from pg_constraint where conname='company_log_source_check' and position('agent_build' in pg_get_constraintdef(oid))>0 and position('board_task' in pg_get_constraintdef(oid))>0),
 'one_press_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_agent_build_change'),
 'runs_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f),
 'viewer_refused',(select position('''contributor''' in pg_get_functiondef(f))>0 and position('''viewer''' in pg_get_functiondef(f))=0)
) from (select 'public.log_agent_build(uuid,uuid,uuid,boolean,text,bigint,text,uuid,uuid)'::regprocedure as f) made;
