-- #1027: the team chat keeps one row for who wrote a person's message, keyed by the Engine's delivery id, with no text of
-- any message; a Member reads only the rows of Agents they may see, and only the function writes one.
select json_build_object(
 'table',to_regclass('public.team_chat_writers') is not null,
 'textless',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='team_chat_writers' and column_name in ('body','text','message','content')),
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_writers'::regclass)
  and not exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_writers' and cmd<>'SELECT'),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_writers' and policyname='team_chat_writers_read' and cmd='SELECT'),
 'write_as_member',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.write_team_chat_writer(uuid,uuid,text)'::regprocedure)
  and position('conversation_can_write(c)' in pg_get_functiondef('public.write_team_chat_writer(uuid,uuid,text)'::regprocedure))>0,
 'write_signed_in_only',has_function_privilege('authenticated','public.write_team_chat_writer(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.write_team_chat_writer(uuid,uuid,text)','execute')
  and not has_function_privilege('service_role','public.write_team_chat_writer(uuid,uuid,text)','execute')
);
