-- #885 (spec #865, ADR 0033 item 7): an Owner asks the main Agent for an Agent in a Conversation and gets it. The main
-- Agent calls gtmworks's plugin tool (lib/engine/gtmworks-plugin/), which makes the Agent's profile inside the Engine;
-- gtmworks then adds the Agent it lacks to its own list.
--
-- Only adds and replaces with the same meaning, so the previous release keeps working beside it (ADR 0023): the send's
-- check names one more thing, an action keeps its old name, and no table or row is removed.

-- The send's check (20270430000000) also says whether the session is an Owner's for the plugin (`owner`): the sender is an
-- active Owner and the Conversation is with the Company's main Agent (may_use_lead_tools). The app marks the session
-- through the plugin's route before the Run starts (lib/conversation-start.mjs); any other Conversation is never marked.
create or replace function public.start_engine_conversation(c uuid, conversation uuid, agent uuid, message text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare existing public.conversations; chosen public.hermes_agents; held text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or message is null then raise exception 'conversationNotFound' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 select * into existing from public.conversations where id=conversation;
 if found then
  if existing.person_id<>auth.uid() or existing.company_id<>c or existing.agent_id is null then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  agent := existing.agent_id;
 end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found or not public.agent_visible_to(c,auth.uid(),agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if (select a.person from public.conversation_addressee(c,message) a limit 1) is not null then
  raise exception 'conversationAddressedOnEngine' using errcode='22023';
 end if;
 if existing.id is null then
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
   values(conversation,c,auth.uid(),agent,chosen.name,'gtmworks-'||gen_random_uuid()::text,now())
   returning * into existing;
  held := existing.hermes_session_id;
 else
  -- Writing in an archived Conversation brings it back, logged as the person's.
  update public.conversations set hermes_session_id=coalesce(hermes_session_id,'gtmworks-'||gen_random_uuid()::text),
   last_message_at=greatest(last_message_at,now()),archived_at=null,archived_by=null
   where id=conversation returning hermes_session_id into held;
  if existing.archived_at is not null then perform public.log_conversation_archive(conversation,false,auth.uid()); end if;
 end if;
 return jsonb_build_object('state','engine','agent',agent,'session',held,
  'note',(select n.note from public.member_notes n where n.company_id=c and n.person_id=auth.uid()),
  'model',existing.model,'model_before',existing.model_before,
  'owner',public.may_use_lead_tools(c,agent,auth.uid()))
  || case when existing.lead_opening then jsonb_build_object('opening',jsonb_build_object(
   'owner',(select split_part(p.name,' ',1) from public.people p where p.id=auth.uid()),
   'language',(select p.language from public.people p where p.id=auth.uid()),
   'lead',chosen.name,'company',(select o.name from public.companies o where o.id=c))) else '{}'::jsonb end;
end $$;

-- Two more lines of an Agent's Activity log: the Owner made it through the main Agent, and gtmworks added one the Engine
-- made that it had missed (the slow check, lib/made-agents.mjs).
create or replace function public.log_agent_action(action text) returns text
language sql immutable set search_path='' as $$
 select case action when 'ATTACH_HERMES_AGENT' then 'agent_added' when 'DEFAULT_HERMES_AGENT' then 'agent_made_main'
  when 'REMOVE_HERMES_AGENT' then 'agent_removed' when 'PROVIDE_BUNDLED_HERMES_AGENT' then 'agent_provided'
  when 'MOVE_COMPANY_PROFILE' then 'agent_own_profile' when 'REQUEST_HERMES_AGENT' then 'agent_requested'
  when 'MOVE_AGENT_PROFILE' then 'agent_own_space' when 'MAIN_MADE_HERMES_AGENT' then 'agent_made_by_main'
  when 'FOUND_HERMES_AGENT' then 'agent_found' else lower(action) end;
$$;

-- The Agents a Company's Engine made that gtmworks lacks, added to its list (#885). `profiles` is the Agents' profiles the
-- Engine lists with a name to show (lib/engine/plugin.mjs readMadeAgents): each `{profile, name, speciality}`, its
-- profile `ag-<the Agent's id>`. One is added when no Agent anywhere has that id and it is not an Agent removed from
-- gtmworks, whose profile the Engine may keep (agent_profile_leftovers, and the removal's line in the Activity log once
-- that is forgotten); the tool already refused a name the Engine holds. It runs on its own profile, made
-- with the main Agent's tools (the worker writes the fixed set again, tools_pending), and its Look is given as any made
-- Agent's is (agent_look_given). `owner` is the Owner whose ask made it, named in the Activity log and as its requester,
-- and only while they are an active Owner of the Company; with none (the slow check) the log says gtmworks added it.
-- Who sees it is the rule for every Agent (agent_visible_to): every Owner, and a Member it is picked for. Answers the
-- ids added. Only the server calls it.
create function public.adopt_engine_agents(c uuid, profiles jsonb, owner uuid default null) returns uuid[]
language plpgsql security definer set search_path='' as $$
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
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed,tools_pending) values(agent,c,true,true);
  insert into public.hermes_agents(id,company_id,profile,name,speciality,requested_by)
   values(agent,c,public.agent_engine_profile(agent),agent_name,job,asker);
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $$;
revoke all on function public.adopt_engine_agents(uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.adopt_engine_agents(uuid,jsonb,uuid) to service_role;

-- The main Agent's standing instructions name the tool now (lib/company-profiles.mjs leadSoul): each main Agent is
-- checked once more, so one still holding the text this release replaces gets the new one, and one its Owner changed
-- keeps theirs.
update public.company_profiles set lead_soul_checked=false where lead_soul_checked;
