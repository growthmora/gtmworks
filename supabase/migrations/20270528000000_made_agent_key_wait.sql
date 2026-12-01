-- #992: an Agent the main Agent's plugin made (#885) has its profile made inside the Engine with no key of the Company's.
-- Once gtmworks adds it (adopt_engine_agents), in a Company holding a Provider's or a tool's key it waits for them, as an
-- Agent made in a Conversation did before #887: the worker's key-giving pass (agent_key_wait_work, release_agent_key_wait,
-- lib/company-profiles.mjs releaseKeyWaits) gives its profile the shared space's keys and the main Agent's model, then ends
-- the wait. A Company holding no key adds it with no wait, as before. No key reaches the database: the wait is a row
-- naming the Agent.
--
-- ADR 0023: the function keeps its signature and meaning for the previous release, which runs against this unchanged.
-- The cutover that follows (20270528000001_made_agent_key_wait_cutover.sql) lets a message reach such an Agent.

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
