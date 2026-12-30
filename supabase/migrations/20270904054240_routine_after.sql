-- #5424: a Routine may start when other Agents' Routines finish (ADR 0099). The main Agent sets, changes and removes that for an
-- Administrator (lib/engine/gtmworks-plugin/after_tool.py); the choice stays in the Engine. The plugin records an act for each, and
-- gtmworks writes the Activity log's row from it, with the Administrator as its actor (lib/agent-acts.mjs). The row names the
-- waiting Routine and its Agent, never the Agents it starts after: a reader of the row may not see those.
--
-- This step only adds a function and its grant (ADR 0023): the previous release never calls it. No table, column or row of
-- anyone's is dropped.

-- One act written, once however often the plugin's record is read: `act` is the plugin's own id for it. `agent` null is the
-- Company's main Agent. `routine_id` is the Engine's own id of the waiting Routine.
create function public.record_main_agent_routine_after(c uuid, act text, actor uuid, agent uuid, routine text, routine_id text, did text,
  acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
declare held public.hermes_agents;
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' or routine is null or btrim(routine)='' or length(routine)>200
  or routine_id is null or routine_id !~ '^[0-9a-f]{6,64}$' or did is null or did not in ('set','removed')
  then raise exception 'routineInvalid' using errcode='22023'; end if;
 select * into held from public.hermes_agents a where a.company_id=c
  and case when record_main_agent_routine_after.agent is null then a.is_default else a.id=record_main_agent_routine_after.agent end;
 if not found then raise exception 'routineAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: one decision, one row.
 perform pg_advisory_xact_lock(hashtextextended('main_agent_routine:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'routineNotAllowed' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',held.id,'routine_after_'||did,
   jsonb_strip_nulls(jsonb_build_object('agent_name',held.name,'routine',case when public.secret_like(routine) then null else routine end,
    'withheld',case when public.secret_like(routine) then true end,'routine_id',routine_id,'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;
revoke all on function public.record_main_agent_routine_after(uuid,text,uuid,uuid,text,text,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_routine_after(uuid,text,uuid,uuid,text,text,text,double precision) to service_role;
