-- #2083: who answered a Team chat prompt is one row by the prompt's id, with no text of the chat (its session's id, #3122, is
-- the Engine's id of the chat); a Member reads only the
-- rows of Agents they may see, and only the server's function writes one and a reader's function names its Member.
select json_build_object(
 'table',to_regclass('public.team_chat_answers') is not null,
 'textless',(select array_agg(column_name::text order by column_name) from information_schema.columns where table_schema='public' and table_name='team_chat_answers' and data_type in ('text','character varying','jsonb','json'))=array['prompt_id','session_id'],
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_answers'::regclass)
  and not exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_answers' and cmd<>'SELECT'),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_answers' and policyname='team_chat_answers_read' and cmd='SELECT'),
 'write_by_server_only',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.write_team_chat_answer(uuid,uuid,uuid,text)'::regprocedure)
  and has_function_privilege('service_role','public.write_team_chat_answer(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.write_team_chat_answer(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.write_team_chat_answer(uuid,uuid,uuid,text)','execute'),
 'names_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.team_chat_answers_of(uuid,uuid,text[])'::regprocedure)
  and has_function_privilege('authenticated','public.team_chat_answers_of(uuid,uuid,text[])','execute')
  and not has_function_privilege('anon','public.team_chat_answers_of(uuid,uuid,text[])','execute')
);
