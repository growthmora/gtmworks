-- #2297 (#2020): a stored Agent name that matches public.secret_like is not copied into a new row of the Activity log, and
-- the Engine's profile list does not store one as it is. Text already stored is exempt from the wider check (#2020): a
-- name written new is still refused (check_agent_rename), and a name stored before the list grew stays, left out of every
-- new row.
--  - One BEFORE INSERT trigger on the log is the only place that decides it, so no writer (log_agent_event, the journal
--    readers record_main_agent_*, the rows each Agent act inserts itself, and any later one) can copy a matching name:
--    the row's `agent_name` is left out and `withheld_agent_name` says one was there; an Agent that is the row's actor
--    (an Agent's own save, a change it proposed, a card it showed) has its name in `actor_name` too, which is left out the
--    same way with `withheld_actor_name`.
--  - adopt_engine_agents adds a profile whose name matches under a neutral name ('Agent' and the start of its id, which a
--    rename replaces) rather than leaving it out: the Engine already holds the profile, so the journal readers that attach
--    the Owner who asked for it, its Apps and its Skills to the Agent's row find the row at once, as for any other.
--
-- A cutover (ADR 0023): the release an update replaces reads a row with no `agent_name` as an unassigned Task or a cleared
-- setting, so the trigger waits until this release's app and worker answer. adopt_engine_agents is made last by an earlier
-- cutover (20270531000001_made_agent_key_wait_cutover.sql), and an install applies cutovers after every other migration.

create function public.withhold_agent_name() returns trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if jsonb_typeof(new.details->'agent_name')='string' and public.secret_like(new.details->>'agent_name') then
  new.details:=(new.details-'agent_name')||jsonb_build_object('withheld_agent_name',true);
 end if;
 if new.actor_kind='agent' and public.secret_like(new.actor_name) then
  new.actor_name:=null;
  new.details:=new.details||jsonb_build_object('withheld_actor_name',true);
 end if;
 return new;
end $$;
revoke all on function public.withhold_agent_name() from public;

create trigger company_log_withhold_agent_name before insert on public.company_log
 for each row when (new.details ? 'agent_name' or new.actor_kind='agent') execute function public.withhold_agent_name();

create or replace function public.adopt_engine_agents(c uuid, profiles jsonb, owner uuid DEFAULT NULL::uuid) returns uuid[]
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
  continue when agent_name='' or exists(select 1 from public.hermes_agents a where a.id=agent)
   or exists(select 1 from public.company_log g where g.company_id=c and g.agent_id=agent and g.action='agent_removed');
  -- The Engine's list is the one way a name reaches gtmworks unchecked: a name that matches is not stored, nor is it
  -- the job an Agent with no speciality is given.
  if public.secret_like(agent_name) then agent_name:='Agent '||left(agent::text,8); end if;
  job:=left(btrim(coalesce(nullif(btrim(coalesce(entry->>'speciality','')),''),agent_name)),200);
  insert into public.hermes_agents(id,company_id,profile,name,speciality,requested_by)
   values(agent,c,public.agent_engine_profile(agent),agent_name,job,asker);
  if holds_key then insert into public.agent_key_waits(agent_id,company_id) values(agent,c); end if;
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $_$;
