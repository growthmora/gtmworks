-- #5083: a Member's reaction on a Team chat's message is one row of who, which message and which of the six, with no text of the chat; a
-- Member reads only the rows of Agents they may see, and only the server's functions write one or tell the Agent of it.
select json_build_object(
 'table',to_regclass('public.team_chat_reactions') is not null,
 'textless',(select array_agg(column_name::text order by column_name) from information_schema.columns where table_schema='public' and table_name='team_chat_reactions' and data_type in ('text','character varying','jsonb','json'))=array['reaction','told_with'],
 'guarded',(select relrowsecurity from pg_class where oid='public.team_chat_reactions'::regclass)
  and not exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_reactions' and cmd<>'SELECT')
  and not has_table_privilege('authenticated','public.team_chat_reactions','insert,update,delete'),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='team_chat_reactions' and policyname='team_chat_reactions_read' and cmd='SELECT'),
 'written_by_server_only',(select bool_and(has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.write_team_chat_reaction(uuid,uuid,uuid,bigint,text,boolean)','public.take_team_chat_reactions(uuid,uuid,text)','public.untake_team_chat_reactions(uuid,uuid,text)']) f),
 'read_by_member',has_function_privilege('authenticated','public.team_chat_reactions_of(uuid,uuid,bigint[],text[],timestamptz)','execute')
  and not has_function_privilege('anon','public.team_chat_reactions_of(uuid,uuid,bigint[],text[],timestamptz)','execute'),
 'fixed_paths',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where pronamespace='public'::regnamespace and proname in ('write_team_chat_reaction','team_chat_reactions_of','take_team_chat_reactions','untake_team_chat_reactions'))
);
