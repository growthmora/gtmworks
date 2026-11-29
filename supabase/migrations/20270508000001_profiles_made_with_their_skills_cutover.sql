-- #1057, the cutover (ADR 0023): the release this one replaced has stopped serving, so the readers that decide whether a
-- Run starts no longer wait for a profile's confirmation. scripts/install.sh applies this step once this release's app
-- and worker answer. A profile gtmworks recorded was made with what is its own (its Run key, its start folder, the line
-- that reads the shared Skills folder and its lock on the shared Skill), and nothing confirms it afterwards:
--  - company_profile_ready is the Company's profile made;
--  - agent_profile_refusal no longer waits for an Agent's profile to be confirmed or to read the shared folder; an Agent
--    waiting for its Company's Provider keys still waits (probe #936);
--  - shared_skills_active, which said a worker was keeping the shared Skills, is false: no worker keeps them, so nothing
--    that still names it (the move of #121, until #1058 removes it) waits for a profile's skills_shared.
-- The two keep their signatures and the functions that call them are unchanged. Nothing is dropped.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270508000000_profiles_made_with_their_skills.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

create or replace function public.company_profile_ready(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.company_profiles p where p.company_id=c);
$$;

create or replace function public.agent_profile_refusal(engine_profile text, c uuid, agent uuid) returns text
language sql stable security definer set search_path='' as $_$
 select case
  when coalesce(engine_profile,'') ~ '^cs-[0-9a-f]{32}$' then 'hermesProfileNotShared'
  when coalesce(engine_profile,'') !~ '^ag-[0-9a-f]{32}$' then null
  when not exists(select 1 from public.agent_profiles p where p.profile=engine_profile and p.agent_id=agent and p.company_id=c) then 'hermesProfileNotShared'
  when exists(select 1 from public.agent_key_waits w where w.agent_id=agent and w.company_id=c) and public.company_holds_provider_key(c) then 'agentToolsPending'
 end;
$_$;

create or replace function public.shared_skills_active(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select false;
$$;
