-- #3122: who stopped or answered in a Team chat is kept with the Bot Chat session, which is part of each receipt's key; only
-- the server's functions write a receipt with its session, and only a signed-in reader's functions read one session's back.
select json_build_object(
 'stops_keyed_by_session',(select array_agg(a.attname::text order by k.n) from pg_constraint c cross join lateral unnest(c.conkey) with ordinality k(attnum,n) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum where c.conname='team_chat_stops_pkey')=array['agent_id','session_id','execution_generation'],
 'answers_keyed_by_session',(select array_agg(a.attname::text order by k.n) from pg_constraint c cross join lateral unnest(c.conkey) with ordinality k(attnum,n) join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.attnum where c.conname='team_chat_answers_pkey')=array['agent_id','session_id','prompt_id'],
 'write_by_server_only',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in ('public.write_team_chat_stop(uuid,uuid,uuid,bigint,text)'::regprocedure,'public.write_team_chat_answer(uuid,uuid,uuid,text,text)'::regprocedure))
  and has_function_privilege('service_role','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text)','execute')
  and not has_function_privilege('authenticated','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text)','execute')
  and not has_function_privilege('anon','public.write_team_chat_stop(uuid,uuid,uuid,bigint,text)','execute')
  and has_function_privilege('service_role','public.write_team_chat_answer(uuid,uuid,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.write_team_chat_answer(uuid,uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.write_team_chat_answer(uuid,uuid,uuid,text,text)','execute'),
 'names_as_member',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in ('public.team_chat_stops_since(uuid,uuid,timestamptz,text)'::regprocedure,'public.team_chat_answers_since(uuid,uuid,timestamptz,text)'::regprocedure,'public.team_chat_answers_of(uuid,uuid,text[],text)'::regprocedure))
  and has_function_privilege('authenticated','public.team_chat_stops_since(uuid,uuid,timestamptz,text)','execute')
  and not has_function_privilege('anon','public.team_chat_stops_since(uuid,uuid,timestamptz,text)','execute')
  and has_function_privilege('authenticated','public.team_chat_answers_since(uuid,uuid,timestamptz,text)','execute')
  and not has_function_privilege('anon','public.team_chat_answers_since(uuid,uuid,timestamptz,text)','execute')
  and has_function_privilege('authenticated','public.team_chat_answers_of(uuid,uuid,text[],text)','execute')
  and not has_function_privilege('anon','public.team_chat_answers_of(uuid,uuid,text[],text)','execute')
);
