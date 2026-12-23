-- #4165: a Conversation's agent_name is a copy of its Agent's name, written when the Conversation is made. A rename
-- wrote hermes_agents.name and the log and never that copy, so an Agent's existing Conversations kept its old name. The
-- rename now writes both in the same transaction, and this migration brings every Conversation still linked to its
-- Agent to the Agent's present name. A Conversation whose Agent was removed (agent_id is null) keeps the name it has;
-- nothing else on the row changes (last_message_at, the read marks, the lists' order).
create or replace function public.rename_agent(c uuid, agent uuid, new_name text, actor uuid) returns text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare kept text:=btrim(coalesce(new_name,'')); old text;
begin
 -- Two renames of one Company wait for each other, so two Agents never end with one name.
 perform pg_advisory_xact_lock(hashtextextended('agent_name:'||c::text,0));
 perform public.check_agent_rename(c,agent,new_name,actor);
 select a.name into old from public.hermes_agents a where a.id=agent and a.company_id=c for update;
 update public.conversations set agent_name=kept where company_id=c and agent_id=agent;
 if old=kept then return kept; end if;
 update public.hermes_agents set name=kept where id=agent and company_id=c;
 -- A name the Agent had before the list grew is stored already and is not copied: the row says it was withheld.
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object('agent_name',kept,'field','name',
    'old',case when public.secret_like(old) then null else old end,
    'withheld_old',case when public.secret_like(old) then true end,'new',kept)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return kept;
end $$;

-- Conversations made before this change take their Agent's present name; detached ones (agent_id is null) keep theirs.
update public.conversations c set agent_name=a.name from public.hermes_agents a
 where c.agent_id=a.id and c.company_id=a.company_id and c.agent_name is distinct from a.name;
