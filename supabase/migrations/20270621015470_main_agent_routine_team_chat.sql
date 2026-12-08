-- #1547: asked for a recurring result in the chat, the main Agent puts the Routine on the Agent that does it and sends
-- its result to that Agent's team chat, as Settings › Recurring tasks' "Send the result to the team chat" does
-- (lib/engine/gtmworks-plugin/teamchat.py). The plugin records two acts, the Routine made and its delivery moved to the
-- team chat, and gtmworks writes the Activity log's two rows from them, the second Settings' own routine_team_chat_on row,
-- with the Administrator whose session asked as its actor (lib/agent-acts.mjs).
--
-- This step only adds a function and its grant (ADR 0023): the previous release never calls it and reads the log as it
-- did. No table, column or row of anyone's is dropped.

-- The routine_team_chat_on row of one Routine the main Agent sent to the team chat, written once however often the
-- plugin's record is read: `act` is the plugin's own id for it. Checked as record_main_agent_routine checks the row of
-- the Routine made: the Administrator held that role at the act's time, and the Agent is the Company's.
create function public.record_main_agent_routine_team_chat(c uuid, act text, actor uuid, agent uuid, routine text,
  acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'routineInvalid' using errcode='22023'; end if;
 if routine is null or btrim(routine)='' or length(routine)>200 or public.secret_like(routine)
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  then raise exception 'routineAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_routine:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'routine_team_chat_on',
   jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'routine',routine,'act',act),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision) to service_role;
