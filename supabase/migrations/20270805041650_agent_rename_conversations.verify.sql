-- #4165: a rename writes its Agent's Conversations' agent_name too, and no Conversation still linked to its Agent keeps
-- another name than the Agent's.
select json_build_object(
 'rename_agent_updates_conversations',position('update public.conversations set agent_name=kept' in pg_get_functiondef('public.rename_agent(uuid,uuid,text,uuid)'::regprocedure))>0,
 'no_conversation_keeps_an_old_agent_name',not exists(
  select 1 from public.conversations c join public.hermes_agents a on a.id=c.agent_id and a.company_id=c.company_id
  where c.agent_name is distinct from a.name)
);
