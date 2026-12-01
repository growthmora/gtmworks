-- #992, the cutover (ADR 0023). An Agent the main Agent's plugin made (#885) has its profile made inside the Engine
-- with no key of the Company's. Once gtmworks adds it (adopt_engine_agents), in a Company holding a Provider's or a
-- tool's key it waits for them, as an Agent made in a Conversation did before #887: the worker's key-giving pass
-- (agent_key_wait_work, release_agent_key_wait, lib/company-profiles.mjs releaseKeyWaits) gives its profile the shared
-- space's keys and the main Agent's model, then ends the wait. A Company holding no key adds it with no wait, as before.
-- No key reaches the database: the wait is a row naming the Agent.
--
-- A message to an Agent on a profile of its own is refused only when its row does not name that profile
-- (agent_own_profile). #1097 named every Agent's profile in its row alone and stopped writing agent_profiles for an Agent
-- the main Agent made, but agent_profile_refusal still asked that table, so such an Agent was refused every message, even
-- once the worker had given it its Company's keys. Every Agent the previous release made on a profile of its own has its
-- row name it, so none is refused that was not before. This is a
-- cutover because earlier cutovers make both functions, and an install applies cutovers after every other migration.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270528000000_made_agent_key_wait.sql' and m.xmin=pg_current_xact_id()::xid) then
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

create or replace function public.adopt_engine_agents(c uuid, profiles jsonb, owner uuid DEFAULT NULL::uuid) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare entry jsonb; agent uuid; agent_name text; job text; added uuid[]:='{}'; asker uuid; holds_key boolean;
begin
 if c is null or jsonb_typeof(profiles)<>'array' then return added; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select m.person_id into asker from public.members m where m.company_id=c and m.person_id=owner and m.role='owner' and m.removed_at is null;
 -- Read under the lock a key change's finish and settle take, so a wait is never written after the last key went.
 holds_key:=public.company_holds_provider_key(c);
 -- At most 100 are added in one call; the rest are left for the next. Every profile is looked at, so an Agent already
 -- listed never holds back one that is not.
 for entry in select value from jsonb_array_elements(profiles) loop
  exit when coalesce(array_length(added,1),0)>=100;
  continue when jsonb_typeof(entry)<>'object' or coalesce(entry->>'profile','') !~ '^ag-[0-9a-f]{32}$';
  agent:=substring(entry->>'profile' from 4)::uuid;
  agent_name:=left(btrim(coalesce(entry->>'name','')),100);
  job:=left(btrim(coalesce(nullif(btrim(coalesce(entry->>'speciality','')),''),agent_name)),200);
  continue when agent_name='' or exists(select 1 from public.hermes_agents a where a.id=agent)
   or exists(select 1 from public.company_log g where g.company_id=c and g.agent_id=agent and g.action='agent_removed');
  insert into public.hermes_agents(id,company_id,profile,name,speciality,requested_by)
   values(agent,c,public.agent_engine_profile(agent),agent_name,job,asker);
  if holds_key then insert into public.agent_key_waits(agent_id,company_id) values(agent,c); end if;
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $_$;
