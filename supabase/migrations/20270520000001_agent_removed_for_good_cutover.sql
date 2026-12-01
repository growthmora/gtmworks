-- #1099 (spec #1089), the cutover (ADR 0023): the release this one replaced has stopped serving, so removing an Agent is
-- only ever this release's removal, which deletes its profile in the Engine first (remove_agent_for_good). The record of
-- kept profiles, agent_profile_leftovers, is switched off: its trigger goes, a Provider key's removal reaches only the
-- profiles of Agents that exist (company_key_profiles), and finding the Engine's Agents reads the Activity log alone for
-- an Agent removed earlier (adopt_engine_agents). Nothing is dropped from a table and no row is changed or deleted: the
-- table stays with its rows until its removal spec (ADR 0036 item 6), and no profile is deleted in the Engine. An install
-- that kept profiles of Agents removed earlier is told so once, here, in the update's own output.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270520000000_agent_removed_for_good.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- The update names the kept profiles once: this migration is applied once per install. It deletes none of them.
do $$
declare kept text;
begin
 select string_agg(format('%s: %s (%s)',k.name,coalesce(nullif(btrim(l.agent_name),''),'an Agent'),l.profile),'; ' order by k.name,l.profile)
  into kept
  from public.agent_profile_leftovers l join public.companies k on k.id=l.company_id
  where not exists(select 1 from public.hermes_agents a where a.profile=l.profile);
 if kept is not null then
  raise notice 'The Engine still keeps the profiles of Agents removed before this update: %. This update deleted none of them. Each stays in its Company''s Engine, with its memory, Skills, Routines and keys, until the Owner deletes it there (hermes profile delete <profile>).',kept;
 end if;
end $$;

-- Removing an Agent writes no kept profile.
drop trigger if exists agent_profile_leftover on public.hermes_agents;

-- The previous release's removal deleted the row and left the profile in the Engine. Only that release called it, and
-- under the Good morning lease its leased form (which runs as its caller); both are closed, so no removal skips the
-- Engine. They stay, uncalled, until their removal spec.
revoke execute on function public.manage_hermes_agent(uuid,uuid) from authenticated;

-- The profiles a Provider key reaches: the Company's shared space, its own profile and each Agent's own; no removed one.
create or replace function public.company_key_profiles(c uuid) RETURNS TABLE(profile text, kind text, agent uuid, name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select x.profile,x.kind,x.agent,x.name from (
  select s.profile,'space' as kind,null::uuid as agent,null::text as name,0 as rank from public.company_shared_spaces s where s.company_id=c
  union all
  select p.profile,'company',k.id,k.name,1 from public.company_profiles p
   left join public.hermes_agents k on k.company_id=c and k.id=public.company_profile_keeper(c) where p.company_id=c
  union all
  select o.profile,'agent',a.id,a.name,2 from public.hermes_agents a cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
   where a.company_id=c and o.profile is not null
 ) x
 where public.is_member(c) and exists(select 1 from public.company_profiles p where p.company_id=c)
 order by x.rank,x.profile;
$$;

-- Finding the Engine's Agents (#1058): an Agent removed earlier is known by the Activity log's entry alone.
create or replace function public.adopt_engine_agents(c uuid, profiles jsonb, owner uuid DEFAULT NULL::uuid) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare entry jsonb; agent uuid; agent_name text; job text; added uuid[]:='{}'; asker uuid;
begin
 if c is null or jsonb_typeof(profiles)<>'array' then return added; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select m.person_id into asker from public.members m where m.company_id=c and m.person_id=owner and m.role='owner' and m.removed_at is null;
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
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $_$;
