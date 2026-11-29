-- #1055 (spec #1054, ADR 0040): a profile is made once and recorded as made, and nothing checks its tools again.
-- gtmworks writes what is an Agent's own into a profile when it makes it (its Run key and its start folder), and the
-- Engine's managed configuration holds everything that is the same for every Agent: its tools, the tools no Agent gets,
-- running code unattended, the Screen starting by itself and the Company knowledge (scripts/engine-managed.yml).
--
-- These two writers replace the worker's read-back of a profile's tools: they set a profile's confirmation without
-- naming, reading or writing the per-Agent sub-agents choice (company_profiles.subagents, agent_profiles.subagents).
-- Every Agent has sub-agents (Omar, 2026-11-29, vault decision 0094), and the Engine has no switch of its own for one
-- profile once the list is managed (docs/engine-probes/profile-setup.md, question 1).
--
-- Only adds (ADR 0023): the previous release's record functions, its sub-agents switch (set_agent_subagents) and its
-- tool-check functions (engine_tools_due, begin_profile_tools, record_profile_tools) stay with their arguments and
-- meaning, so an update that fails keeps that release serving on the schema it was built for. Nothing is dropped.

create function public.record_company_profile_made(c uuid, engine_profile text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if engine_profile is distinct from public.company_engine_profile(c) then raise exception 'companyProfileInvalid' using errcode='22023'; end if;
 insert into public.company_profiles(company_id,profile,tools_confirmed,tools_pending) values (c,engine_profile,true,false)
  on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
end $$;
revoke all on function public.record_company_profile_made(uuid,text) from public,anon,authenticated;
grant execute on function public.record_company_profile_made(uuid,text) to service_role;

-- Only the database-side way of making an Agent writes an owner record; the worker records a profile it made on one
-- that exists.
create function public.record_agent_profile_made(agent uuid, engine_profile text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if engine_profile is distinct from public.agent_engine_profile(agent) then raise exception 'agentProfileInvalid' using errcode='22023'; end if;
 update public.agent_profiles set tools_confirmed=true,tools_pending=false where agent_id=agent;
end $$;
revoke all on function public.record_agent_profile_made(uuid,text) from public,anon,authenticated;
grant execute on function public.record_agent_profile_made(uuid,text) to service_role;
