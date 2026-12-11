-- #2082: who stopped a Team chat Turn is one row by the Turn's execution generation, with no text of the chat; a Member
-- reads only the rows of Agents they may see, and only the two functions write one and name its Member.
select json_build_object(
 'table',to_regclass('public.team_chat_stops') is not null,
 'textless',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='team_chat_stops' and data_type in ('text','character varying','jsonb','json')),
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_stops'::regclass)
  and not exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_stops' and cmd<>'SELECT'),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_stops' and policyname='team_chat_stops_read' and cmd='SELECT'),
 'write_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.write_team_chat_stop(uuid,uuid,bigint)'::regprocedure)
  and position('conversation_can_write(c)' in pg_get_functiondef('public.write_team_chat_stop(uuid,uuid,bigint)'::regprocedure))>0
  and has_function_privilege('authenticated','public.write_team_chat_stop(uuid,uuid,bigint)','execute')
  and not has_function_privilege('anon','public.write_team_chat_stop(uuid,uuid,bigint)','execute')
  and not has_function_privilege('service_role','public.write_team_chat_stop(uuid,uuid,bigint)','execute'),
 'names_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.team_chat_stops_since(uuid,uuid,timestamptz)'::regprocedure)
  and has_function_privilege('authenticated','public.team_chat_stops_since(uuid,uuid,timestamptz)','execute')
  and not has_function_privilege('anon','public.team_chat_stops_since(uuid,uuid,timestamptz)','execute')
);
