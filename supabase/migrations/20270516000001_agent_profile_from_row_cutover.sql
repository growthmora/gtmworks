-- #1097 (spec #1089), the cutover (ADR 0023): the release this one replaced has stopped serving, so every function that
-- named an Agent's profile from agent_profiles reads it from the Agent's own row (agent_own_profile), adopting an Agent
-- the main Agent made stops writing that table, and the record that a Company's first profile was made writes no set-up
-- flag. The wait for keys lists every waiting Agent on a profile of its own: an Agent's row is written only once the
-- Engine made its profile, so no set-up flag holds one back. A made Agent's Look no longer reads its template, and a
-- face counts as in use only for an Agent that exists. Nothing is dropped from a table and no row is changed:
-- agent_profiles, its columns, company_profiles' switched-off columns and hermes_agents.template stay until their
-- removal spec (ADR 0036 item 6).

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270516000000_agent_profile_from_row.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- Which profiles a person may reach: the Company's own first, then each Agent's own.
create or replace function public.company_engine_target(c uuid) returns table(profile text, profiles text[])
 language sql stable security definer set search_path='' as $$
 -- `profile` is the Company's own profile, null before the worker makes it; the root profile is the Engine's and is
 -- never one of these. `profiles` is every profile of this Company and no other Company's, the Company's own first.
 select (select p.profile from public.company_profiles p where p.company_id=c),
  coalesce(array(select x.profile from (
    select p.profile, true as own from public.company_profiles p where p.company_id=c
    union all
    select o.profile, false from public.hermes_agents a cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
     where a.company_id=c and o.profile is not null) x order by x.own desc, x.profile),'{}'::text[])
 where public.is_member(c);
$$;

-- The Agents of a Company for the Engine's screens: `own` is an Agent that keeps a profile of its own, or the Company's
-- profile alone.
create or replace function public.company_app_agents(c uuid) returns table(agent uuid, name text, connection uuid, profile text, main boolean, own boolean)
 language sql stable security definer set search_path='' as $$
 select a.id,a.name,a.connection_id,a.profile,a.is_default,
  (a.profile=p.profile and a.id=public.company_profile_keeper(c)) or public.agent_own_profile(c,a.id) is not null
 from public.hermes_agents a join public.company_profiles p on p.company_id=c
 where a.company_id=c and public.can_see_agent(c,a.id)
  and (a.profile=p.profile or a.profile=public.agent_engine_profile(a.id))
 order by a.is_default desc,a.name,a.id;
$$;

-- Each Agent's models: the previous release read the stored model and sub-agent choices, which no reader has now.
drop function public.company_agent_models(uuid);
create function public.company_agent_models(c uuid) returns table(agent uuid, name text, profile text, own boolean, choosable boolean)
 language sql stable security definer set search_path='' as $$
 select a.id,a.name,a.profile,
  public.is_profile_keeper(c,a.id) or o.profile is not null,
  case when o.profile is not null then true else public.keeps_profile_alone(c,a.id) end
 from public.hermes_agents a
  cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
  join public.company_profiles p on p.company_id=c
 where a.company_id=c and public.can_see_agent(c,a.id)
  and (a.profile=p.profile or a.profile=public.agent_engine_profile(a.id))
 order by a.is_default desc,a.name,a.id;
$$;
revoke all on function public.company_agent_models(uuid) from public,anon;
grant execute on function public.company_agent_models(uuid) to authenticated;

-- Every profile of every Company the worker looks after: the previous release read each one's sub-agent switch.
drop function public.engine_tools_due();
create function public.engine_tools_due() returns table(company_id uuid, profile text)
 language sql stable security definer set search_path='' as $_$
 select due.company_id,due.profile from (
  select distinct a.company_id,a.profile,md5(a.profile||date_trunc('minute',now())::text) as turn
  from public.hermes_agents a where a.profile ~ '^(co|ag)-[0-9a-f]{32}$') due
 order by due.turn limit 500;
$_$;
revoke all on function public.engine_tools_due() from public,anon,authenticated;
grant execute on function public.engine_tools_due() to service_role;

-- The profiles a Provider key reaches: the space, the Company's own, each Agent's own, and a removed Agent's kept one.
create or replace function public.company_key_profiles(c uuid) returns table(profile text, kind text, agent uuid, name text)
 language sql stable security definer set search_path='' as $$
 select x.profile,x.kind,x.agent,x.name from (
  select s.profile,'space' as kind,null::uuid as agent,null::text as name,0 as rank from public.company_shared_spaces s where s.company_id=c
  union all
  select p.profile,'company',k.id,k.name,1 from public.company_profiles p
   left join public.hermes_agents k on k.company_id=c and k.id=public.company_profile_keeper(c) where p.company_id=c
  union all
  select o.profile,'agent',a.id,a.name,2 from public.hermes_agents a cross join lateral (select public.agent_own_profile(c,a.id) as profile) o
   where a.company_id=c and o.profile is not null
  union all
  select l.profile,'removed',l.agent_id,l.agent_name,3 from public.agent_profile_leftovers l
   where l.company_id=c and not exists(select 1 from public.hermes_agents a where a.profile=l.profile)
 ) x
 where public.is_member(c) and exists(select 1 from public.company_profiles p where p.company_id=c)
 order by x.rank,x.profile;
$$;

create or replace function public.finish_provider_key_change(c uuid, key_provider text, now_held boolean, reached text[], answered boolean DEFAULT true) returns text[]
 language plpgsql security definer set search_path='' as $_$
declare kept boolean;
begin
 if coalesce(key_provider,'') !~ '^[a-z0-9][a-z0-9._-]{0,63}$' then raise exception 'keyInvalid' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 -- A change whose begin the database did not take has no row yet: its finish records the hold all the same.
 insert into public.company_key_holds as h(company_id,provider,held,changing,uncertain,changed_at,version)
  values(c,key_provider,case when not answered then false else coalesce(now_held,false) end,false,coalesce(not answered,false),case when not answered then now() end,(select coalesce(max(k.version),0)+1 from public.company_key_holds k where k.company_id=c))
  -- An unanswered set keeps the hold the Company had: its mark holds the Company's Agents until the space settles it.
  on conflict (company_id,provider) do update set held=case when not answered then h.held else coalesce(now_held,h.held) end,changing=false,
   uncertain=case when not answered then true when answered and now_held then false else h.uncertain end,
   changed_at=case when not answered then now() else h.changed_at end,version=(select coalesce(max(k.version),0)+1 from public.company_key_holds k where k.company_id=c)
  returning h.held into kept;
 if not public.company_holds_provider_key(c) then
  delete from public.agent_key_waits w where w.company_id=c;
  return '{}';
 end if;
 if not coalesce(kept,false) then return '{}'; end if;
 delete from public.agent_key_waits w
  where w.company_id=c and public.agent_own_profile(c,w.agent_id)=any(coalesce(reached,'{}'));
 return array(select o.profile from public.agent_key_waits w cross join lateral (select public.agent_own_profile(w.company_id,w.agent_id) as profile) o
  where w.company_id=c and o.profile is not null order by w.id);
end $_$;

-- An Agent's wait for its keys: each waiting Agent on a profile of its own, in a Company that holds a key.
create or replace function public.agent_key_wait_work() returns table(company_id uuid, agent_id uuid, profile text, space text, keeper text, seen bigint)
 language sql stable security definer set search_path='' as $$
 select w.company_id,w.agent_id,o.profile,s.profile,k.profile,
  (select coalesce(max(h.version),0) from public.company_key_holds h where h.company_id=w.company_id)
 from public.agent_key_waits w
 cross join lateral (select public.agent_own_profile(w.company_id,w.agent_id) as profile) o
 join public.company_shared_spaces s on s.company_id=w.company_id
 join public.hermes_agents k on k.company_id=w.company_id and k.is_default and k.profile is not null
 where o.profile is not null and public.company_holds_provider_key(w.company_id)
 order by w.id;
$$;

create or replace function public.release_agent_key_wait(agent uuid, engine_profile text, seen bigint) returns boolean
 language plpgsql security definer set search_path='' as $$
declare c uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select a.company_id into c from public.hermes_agents a
  where a.id=agent and public.agent_own_profile(a.company_id,a.id)=engine_profile;
 if not found or seen is null then return false; end if;
 if exists(select 1 from public.company_key_holds h where h.company_id=c and (h.version>seen or h.changing)) then return false; end if;
 delete from public.agent_key_waits w where w.agent_id=agent and w.company_id=c;
 return found;
end $$;

-- An Agent's row may name a profile of its own only when that profile is named from its id, and an Agent on its own
-- profile stays in the Company whose Engine holds that profile.
create or replace function public.guard_agent_profile_agent() returns trigger
 language plpgsql security definer set search_path='' as $_$
begin
 if new.profile ~ '^ag-[0-9a-f]{32}$' and (new.profile is distinct from public.agent_engine_profile(new.id)
  or (tg_op='UPDATE' and new.company_id is distinct from old.company_id)) then
  raise exception 'hermesProfileNotShared' using errcode='42501'; end if;
 return new;
end $_$;

-- The main Agent is on its Company's own profile (#1096), so the lead is that Agent.
create or replace function public.is_company_lead(c uuid, agent uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.hermes_agents a
  where a.id=agent and a.company_id=c and a.is_default and a.profile=public.company_engine_profile(c));
$$;

create or replace function public.keep_agent_profile_leftover() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into public.agent_profile_leftovers(profile,company_id,agent_id,agent_name)
  select o.profile,old.company_id,old.id,old.name from (select public.agent_own_profile(old.company_id,old.id) as profile) o
  where o.profile is not null
  on conflict (profile) do nothing;
 return old;
end $$;

-- Adopting an Agent the main Agent made writes its row only: the row names its profile.
create or replace function public.adopt_engine_agents(c uuid, profiles jsonb, owner uuid DEFAULT NULL::uuid) returns uuid[]
 language plpgsql security definer set search_path='' as $_$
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
   or exists(select 1 from public.agent_profile_leftovers l where l.profile=entry->>'profile')
   or exists(select 1 from public.company_log g where g.company_id=c and g.agent_id=agent and g.action='agent_removed');
  insert into public.hermes_agents(id,company_id,profile,name,speciality,requested_by)
   values(agent,c,public.agent_engine_profile(agent),agent_name,job,asker);
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $_$;

-- That a Company's first profile was made: its row, with no set-up flag.
create or replace function public.record_company_profile_made(c uuid, engine_profile text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if engine_profile is distinct from public.company_engine_profile(c) then raise exception 'companyProfileInvalid' using errcode='22023'; end if;
 insert into public.company_profiles(company_id,profile) values (c,engine_profile) on conflict (company_id) do nothing;
end $$;

-- A face is in use while its Agent exists.
create or replace function public.agent_look_in_use(look public.agent_looks) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.hermes_agents a where a.id=look.agent_id and a.company_id=look.company_id);
$$;

-- A made Agent's Look, given as its row is written, with no template.
create or replace function public.give_made_agent_look() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform public.give_new_agent_look(new.company_id,new.id,new.is_default);
 return null;
end $$;
