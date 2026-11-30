-- #1096 (spec #1089, vault decision 0096): the main Agent is the Company's own Agent, always. The mark is written
-- once, when the Company's own profile is attached: the Agent on that profile is the main one, and no other Agent can
-- carry the mark. No screen or route moves it any more, and removing the main Agent is refused.
--
-- This first step keeps the previous release's signature (ADR 0023) but not its move: its `default` intent is refused
-- and a removal of the main Agent is refused too, so nothing moves the mark while the release it replaces still serves.
-- The cutover (20270513000003_main_agent_companys_own_cutover.sql) removes the intent and the replacement from the
-- functions once that release is gone.
--
-- Before the rule is enforced, an install whose mark was moved is put right: the Company's own Agent takes the mark
-- back and one Activity log line says so. An install whose Company has no Agent on its own profile cannot be put right;
-- the installer refuses that update before it changes anything and names the Company (scripts/install.sh).

-- The mark back on the Agent on the Company's own profile, once per Company, and one log line for each. The installer
-- refuses a Company with none before any migration runs; this is the same refusal where a database skips that guard.
do $$
declare moved record; own_agent uuid;
begin
 for moved in
  select a.company_id, a.id as wrong_agent, c.name
  from public.hermes_agents a join public.companies c on c.id=a.company_id
  where a.is_default and a.profile<>public.company_engine_profile(a.company_id)
 loop
  own_agent:=public.company_profile_agent(moved.company_id);
  if own_agent is null then
   raise exception 'This install has a Company with no Agent on its own profile: %. The main Agent is the Company''s own, so this update cannot put its mark back.',moved.name
    using errcode='P0001';
  end if;
  update public.hermes_agents set is_default=false where id=moved.wrong_agent;
  update public.hermes_agents set is_default=true where id=own_agent;
  perform public.log_agent_event(moved.company_id,null,null,own_agent,'DEFAULT_HERMES_AGENT','{}');
 end loop;
end $$;

-- A main Agent is the Agent on its Company's own profile. A Company has one main Agent (hermes_one_default, from
-- 20261125); this refuses a mark on any other Agent, whoever writes it. A shared-space profile is left to its own guard,
-- so that refusal keeps its plainer name.
create function public.guard_main_agent_profile() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.is_default and new.profile<>public.company_engine_profile(new.company_id) and new.profile !~ '^cs-[0-9a-f]{32}$' then
  raise exception 'hermesMainNotOwn' using errcode='42501';
 end if;
 return new;
end $$;
revoke all on function public.guard_main_agent_profile() from public,anon,authenticated,service_role;
create trigger main_agent_profile before insert or update of is_default,profile,company_id on public.hermes_agents
 for each row execute function public.guard_main_agent_profile();

-- Removing an Agent, for this release's route. The main Agent is the Company's own and is refused.
create function public.manage_hermes_agent(c uuid, a uuid) returns void
 language plpgsql security definer set search_path='' as $function$
declare current_agent public.hermes_agents; actor text;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'hermesNotAllowed' using errcode='42501'; end if;
 -- This install has few assignment writes; one lock serializes profile sharing and company defaults together.
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into current_agent from public.hermes_agents where id=a and company_id=c;
 if current_agent.id is null then raise exception 'hermesAgentNotFound' using errcode='P0002'; end if;
 if current_agent.is_default then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
 select name into actor from public.people where id=auth.uid();
 perform public.log_agent_event(c,auth.uid(),actor,a,'REMOVE_HERMES_AGENT','{}');
 delete from public.hermes_agents where id=a;
end;
$function$;
revoke all on function public.manage_hermes_agent(uuid,uuid) from public,anon,service_role;
grant execute on function public.manage_hermes_agent(uuid,uuid) to authenticated;

-- The previous release's call keeps its signature, so an update can finish while it serves, but it moves nothing: its
-- `default` intent and a removal of the main Agent are both refused. A removal of another Agent works as before.
create or replace function public.manage_hermes_agent(c uuid, intent text, a uuid, replacement uuid default null) returns void
 language plpgsql security definer set search_path='' as $function$
declare current_agent public.hermes_agents; actor text;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'hermesNotAllowed' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into current_agent from public.hermes_agents where id=a and company_id=c;
 if current_agent.id is null then raise exception 'hermesAgentNotFound' using errcode='P0002'; end if;
 if intent='default' then
  raise exception 'hermesMainFixed' using errcode='P0001';
 elsif intent='remove' then
  if current_agent.is_default then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
  select name into actor from public.people where id=auth.uid();
  perform public.log_agent_event(c,auth.uid(),actor,a,'REMOVE_HERMES_AGENT','{}');
  delete from public.hermes_agents where id=a;
 else raise exception 'hermesAgentFailed'; end if;
end;
$function$;

-- The previous release's leased change keeps its shape too, and the removal it makes refuses the main Agent through
-- manage_hermes_agent. Nothing takes the mark under the lease.
create or replace function public.manage_hermes_agent_leased(c uuid, holder uuid, intent text, a uuid, replacement uuid default null) returns void
language plpgsql set search_path='' as $$
begin
 if not public.renew_morning_lease(c,holder) then raise exception 'morningLeaseLost' using errcode='55P03'; end if;
 perform public.manage_hermes_agent(c,intent,a,replacement);
end $$;
