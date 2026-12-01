-- #992, the cutover (ADR 0023): a message to an Agent on a profile of its own is refused only when its row does not name
-- that profile (agent_own_profile). #1097 named every Agent's profile in its row alone and stopped writing agent_profiles
-- for an Agent the main Agent made, but agent_profile_refusal still asked that table, so such an Agent was refused every
-- message, and so is one the first step makes waiting for its Company's keys once the worker gives them. Every Agent the
-- previous release made on a profile of its own has its row name it, so none is refused that was not before. This is a
-- cutover because the one-set-of-tools cutover makes this function too, and the installer applies cutovers last.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270527000000_made_agent_key_wait.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

create or replace function public.agent_profile_refusal(engine_profile text, c uuid, agent uuid) returns text
language sql stable security definer set search_path='' as $_$
 select case
  when coalesce(engine_profile,'') ~ '^cs-[0-9a-f]{32}$' then 'hermesProfileNotShared'
  when coalesce(engine_profile,'') !~ '^ag-[0-9a-f]{32}$' then null
  when public.agent_own_profile(c,agent) is distinct from engine_profile then 'hermesProfileNotShared'
  when exists(select 1 from public.agent_key_waits w where w.agent_id=agent and w.company_id=c) and public.company_holds_provider_key(c) then 'agentToolsPending'
 end;
$_$;
