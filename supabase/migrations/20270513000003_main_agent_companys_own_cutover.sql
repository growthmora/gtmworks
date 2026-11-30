-- #1096, the cutover (ADR 0023): the release this one replaced has stopped serving, so the intent that moved the main
-- mark and the replacement a removal of the main Agent named are gone. What stays is one function that removes another
-- Agent: the main Agent is the Company's own and is refused.
--
-- A mark moved before this cutover goes back to the Agent on the Company's own profile, with one Activity log line. From
-- now on the database refuses a mark on any other Agent. Nothing is dropped from a table and no row is deleted.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270513000002_main_agent_companys_own.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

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

-- The previous release's two functions kept their shape until now; the removal this release makes is the one function
-- that stays.
drop function public.manage_hermes_agent_leased(uuid,uuid,text,uuid,uuid);
drop function public.manage_hermes_agent(uuid,text,uuid,uuid);

create function public.manage_hermes_agent_leased(c uuid, holder uuid, a uuid) returns void
language plpgsql set search_path='' as $$
begin
 if not public.renew_morning_lease(c,holder) then raise exception 'morningLeaseLost' using errcode='55P03'; end if;
 perform public.manage_hermes_agent(c,a);
end $$;
revoke all on function public.manage_hermes_agent_leased(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.manage_hermes_agent_leased(uuid,uuid,uuid) to authenticated;
