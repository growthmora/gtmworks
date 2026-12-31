-- #5828: who stopped a Team chat Turn may be written with how long before the Stop was sent, by the server alone.
select json_build_object(
 'write_by_server_only',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval)'::regprocedure)
  and has_function_privilege('service_role','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval)','execute')
  and not has_function_privilege('authenticated','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval)','execute')
  and not has_function_privilege('anon','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval)','execute')
);
