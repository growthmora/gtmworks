-- #1352: the main Agent puts a Routine on another Agent of the team for an Administrator, the Agent it has just made
-- included, with gtmworks's plugin tool (lib/engine/gtmworks-plugin/routines.py); the Routine is that Agent's own cron job
-- in the Engine, which gtmworks keeps no copy of. Each one is in the Activity log with that Administrator's name, as a task
-- added in Settings › Recurring tasks is: the plugin records the act and gtmworks reads it and asks for the one row here
-- (lib/agent-acts.mjs). The main Agent's default instructions change too (lib/company-profiles.mjs leadSoul): recurring
-- work goes on the Agent that does it, never on the main Agent itself. Each main Agent is checked once more, so one still
-- holding a default this release replaces gets the new one, and one its Owner rewrote keeps theirs.
--
-- This step only adds a function and its grant, and changes the check flag, which the previous release reads the same way
-- (ADR 0023). No table, column or row of anyone's is dropped.

-- One Routine put on an Agent, written once however often the plugin's record is read: `act` is the plugin's own id for
-- it. The actor is the Administrator whose marked session asked, with the role they held at the act's time
-- (was_company_owner_at). The row is Settings' own routine_created row: the Routine's name and its schedule.
create function public.record_main_agent_routine(c uuid, act text, actor uuid, agent uuid, routine text, schedule text,
  acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'routineInvalid' using errcode='22023'; end if;
 if routine is null or btrim(routine)='' or length(routine)>200 or public.secret_like(routine)
  or schedule is null or schedule !~ '^[0-9*,/-]{1,20}( [0-9*,/-]{1,20}){4}$'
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
   'agent',agent,'routine_created',
   jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'routine',routine,'schedule',schedule,'act',act),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_routine(uuid,text,uuid,uuid,text,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_routine(uuid,text,uuid,uuid,text,text,double precision) to service_role;

update public.company_profiles set lead_soul_checked=false where lead_soul_checked;
