-- #4203: the Activity log says that an outside system's event started a Run of an Agent, and which webhook it came
-- through. A webhook that hands its events to a Routine is marked so: Hermes answers before that Routine runs, so the line
-- says the event was passed on, not that a Run started. gtmworks is the line's actor. The event itself is never here: the Engine holds it, in the Run's own session.
create function public.record_agent_event(c uuid, agent uuid, webhook text, routine boolean) returns void
language plpgsql security definer set search_path to '' as $$
declare held public.hermes_agents;
begin
 if webhook is null or webhook !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'agentEventInvalid' using errcode='22023'; end if;
 select * into held from public.hermes_agents a where a.company_id=c and a.id=record_agent_event.agent;
 if not found then raise exception 'agentEventAgentUnknown' using errcode='P0002'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,null,'system','gtmworks','agent',held.id,'agent_event_run',
   jsonb_strip_nulls(jsonb_build_object('webhook',webhook,'agent_name',held.name,'routine',nullif(routine,false))),'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $$;
revoke all on function public.record_agent_event(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.record_agent_event(uuid,uuid,text,boolean) to service_role;
