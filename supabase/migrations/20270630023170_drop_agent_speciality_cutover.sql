-- #2317: `hermes_agents.speciality`, gtmworks's legacy copy of the Engine profile's `description`, goes, with its check.
--
-- #2104 made every Agent's About come from the Engine profile's `description`, and the first release that no longer reads
-- the column is v0.4.0. A cutover (ADR 0023): the release an update replaces still reads and writes the column (its MCP
-- `list_agents` selects it) while it serves, so it goes only once this release's app and worker answer.
--
-- Every function that read or wrote the column is made again here without it, so the column can go. What each keeps and
-- what it loses:
--  * adopt_engine_agents, lead_create_agent, attach_company_profile: the Agent's row no longer takes the About. The Engine
--    holds it (the profile's description, which the plugin's tool and the Engine's own JSON still call `speciality`). The
--    Activity log's `job` of an Agent found or requested is the act's own record of what was asked, and stays.
--  * The hidden-Agent request (agents_hidden_from, may_ask_to_open_agents, agent_ask_to_open, and the `hidden` list of
--    pin_lead_brief and pin_run_brief) keyed an Agent by its stored job. It is keyed by the Agent's name now: the brief's
--    `hidden` entries say `job` with the Agent's name, a call names the Agent by name (case and outer spaces ignored), and an
--    Agent hidden from a person is not offered when an Agent they see has the same name, as one with the same job was not.
--    Two hidden Agents of one name are one offer, as two of one job were. The old Conversation record these belong to is
--    removed by ADR 0033 item 6; this keeps them working until it goes.
--  * The brief's `agents` (pin_lead_brief, pin_run_brief) and begin_handover's `targets` name each Agent without its job:
--    the Lead reads each profile's description from the Engine with the plugin's team tool (read_team), the one copy.
--  * channel_agent_list, channel_handover_targets, conversation_handover_agents and good_morning_switch_work no longer
--    answer the `speciality` / `job` column; nothing in this release reads it.
--  * The Agent a person sees in the sidebar, the Agents list or the @-menu draws its About from the Engine, not from here.

drop function public.channel_agent_list(uuid);
drop function public.channel_handover_targets(bigint);
drop function public.conversation_handover_agents(uuid,uuid);
drop function public.good_morning_switch_work();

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
  insert into public.hermes_agents(id,company_id,profile,name,requested_by)
   values(agent,c,public.agent_engine_profile(agent),agent_name,asker);
  if holds_key then insert into public.agent_key_waits(agent_id,company_id) values(agent,c); end if;
  perform public.log_agent_event(c,asker,null,agent,case when asker is null then 'FOUND_HERMES_AGENT' else 'MAIN_MADE_HERMES_AGENT' end,
   jsonb_build_object('job',job));
  added:=added||agent;
 end loop;
 return added;
end $_$;

create or replace function public.agent_ask_to_open(conversation uuid, run text, call text, job text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations; target public.hermes_agents; kept public.agent_access_requests; named uuid;
begin
 select * into kept from public.agent_access_requests r where r.conversation_id=conversation and r.run_id=run and r.call_id=call;
 if found then return jsonb_build_object('state','shown','card',kept.id); end if;
 select * into talk from public.conversations where id=conversation;
 if not found or talk.agent_id is null
  or not exists(select 1 from public.conversation_messages m where m.conversation_id=conversation and m.author='person' and m.run_id=run)
  or not public.may_ask_to_open_agents(talk.company_id,talk.agent_id,talk.person_id) then return jsonb_build_object('state','refused'); end if;
 if nullif(btrim(coalesce(job,'')),'') is null or length(job)>200 then return jsonb_build_object('state','invalid'); end if;
 select * into target from public.agents_hidden_from(talk.company_id,talk.person_id) a
  where lower(btrim(a.name))=lower(btrim(job)) order by a.id limit 1;
 if not found then return jsonb_build_object('state','ignored'); end if;
 named:=public.agent_access_named(talk.company_id,talk.person_id,target.id);
 if named is null then return jsonb_build_object('state','ignored'); end if;
 insert into public.agent_access_requests(company_id,conversation_id,run_id,call_id,agent_id,asked_by,named_to)
  values(talk.company_id,conversation,run,call,target.id,talk.person_id,named)
  on conflict (conversation_id,run_id,call_id) do nothing returning * into kept;
 if kept.id is null then
  select * into kept from public.agent_access_requests r where r.conversation_id=conversation and r.run_id=run and r.call_id=call;
 end if;
 return jsonb_build_object('state','shown','card',kept.id);
end $$;

create or replace function public.agents_hidden_from(c uuid, person uuid) RETURNS SETOF public.hermes_agents
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select a.* from public.hermes_agents a where a.company_id=c and not a.is_default and not public.agent_visible_to(c,person,a.id)
  and not exists(select 1 from public.hermes_agents v where v.company_id=c and v.id<>a.id and public.agent_visible_to(c,person,v.id)
   and lower(btrim(v.name))=lower(btrim(a.name)));
$$;

create or replace function public.attach_company_profile(c uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare first_owner uuid; agent uuid;
begin
 -- The same lock as agent assignments: a company is provided once, even with a second worker.
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if not public.company_profile_ready(c) or exists(select 1 from public.hermes_agents a where a.company_id=c) then return false; end if;
 select m.person_id into first_owner from public.members m where m.company_id=c and m.role='owner' and m.removed_at is null order by m.person_id limit 1;
 if first_owner is null then return false; end if;
 insert into public.hermes_agents(company_id,profile,name,is_default) values(c,public.company_engine_profile(c),'Lead',true) returning id into agent;
 perform public.log_agent_event(c,first_owner,null,agent,'PROVIDE_BUNDLED_HERMES_AGENT','{}');
 return true;
end $$;

create or replace function public.begin_handover(h bigint) RETURNS TABLE(state text, attempt integer, company uuid, profile text, session uuid, input text, instructions text, targets jsonb)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare r public.agent_handovers; talk public.conversations; chan uuid; person uuid; target public.hermes_agents; asking_agent public.hermes_agents; asking text; began timestamptz; job text; asker text; came text; whom text;
begin
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into r from public.agent_handovers where id=h for update;
 if r.id is null or r.state not in ('waiting','handing','returning') then return; end if;
 -- A child has no follow-up leg: once its own leg ended, the handover it serves reads its answer or its failure.
 if r.state='returning' and r.parent_id is not null then
  update public.agent_handovers set state='done', closed_at=now(), attempted_at=null where id=h; return;
 end if;
 if r.attempted_at is not null and r.attempted_at > now()-interval '30 seconds' then return; end if;
 -- The asked Agent's answer waits for every job it handed on (#477).
 if r.state='handing' and exists(select 1 from public.agent_handovers c where c.parent_id=h and c.state not in ('done','failed')) then return; end if;
 -- A target works in one session per chat (or channel): a second job to the same Agent waits while the first may still
 -- be running — an open Run, or a start whose answer was lost (its attempts above zero, as #354 reads one). Every
 -- handover of that place and Agent is counted, not only a command's, since they share the session: a Conversation's by
 -- its id, a channel's by its channel (the target's session there is the channel's, whatever message made the handover).
 -- The asked Agent's answer leg (#477) runs in that same session, so it waits and holds the same way. The row itself is
 -- left out, so a lost start still retries. A lost start given up since may still be running, so it holds the session
 -- until its window ends (session_held_until). The follow-up leg does not wait: it runs in the asking Agent's session.
 -- A start held here notes when, so its ten minutes count from the moment it could go.
 if r.state in ('waiting','handing') and exists(select 1 from public.agent_handovers o
  where o.id<>h and o.to_agent=r.to_agent
   and (case when r.conversation_id is not null then o.conversation_id=r.conversation_id
     else exists(select 1 from public.channel_messages mine join public.channel_messages theirs on theirs.channel_id=mine.channel_id
      where mine.id=r.channel_message_id and theirs.id=o.channel_message_id) end)
   and (o.state in ('target','answering') or o.state='waiting' and o.target_attempts>0 or o.state='handing' and o.answer_attempts>0
    or o.session_held_until>now())) then
  if r.state='waiting' and r.target_attempts=0 then update public.agent_handovers set start_waited_at=now() where id=h; end if;
  return;
 end if;
 select * into target from public.hermes_agents where id=r.to_agent;
 if r.conversation_id is not null then
  select * into talk from public.conversations where id=r.conversation_id;
  select * into asking_agent from public.hermes_agents where id=talk.agent_id and talk.company_id=r.company_id;
  person := talk.person_id;
 else
  select m.channel_id, m.person_id into chan, person from public.channel_messages m where m.id=r.channel_message_id;
  select * into asking_agent from public.hermes_agents where id=r.from_agent and company_id=r.company_id;
 end if;
 select a.name into asker from public.hermes_agents a where a.id=r.from_agent and a.company_id=r.company_id;
 asker := coalesce(nullif(btrim(asker),''),'Lead');
 whom := case when r.conversation_id is null then 'team' else 'person' end;

 if r.state='waiting' then
  -- Given up (a start that never came within ten minutes, or a lost one within a day), a target that cannot run at all,
  -- a person who may no longer hand work over there (handover_writer: removed, now a Viewer, or out of the channel), or,
  -- for a job command, a target no longer the person's to call (#354): no Run starts. A command's handover ends there,
  -- its target never answering, so the person's own Run ends as failed and the chat says the reply did not come; any
  -- other job goes on to the asking Agent's follow-up, or to its parent's answer, which tells of it.
  -- Both windows count from when the start could go: when the job was made, or the last time another job held it.
  -- A lost start given up here keeps the target's session held until its own window would have ended.
  if (r.target_attempts=0 and coalesce(r.start_waited_at,r.created_at) < now()-interval '10 minutes')
   or (r.target_attempts>0 and coalesce(r.start_waited_at,r.created_at) < now()-interval '1 day')
   or target.id is null or target.profile is null
   or not public.handover_writer(h)
   or (r.answers_person and not public.agent_visible_to(r.company_id, person, target.id)) then
   if r.answers_person then
    update public.agent_handovers set state='failed', target_outcome='failed', attempted_at=null, closed_at=now(),
     session_held_until=case when r.target_attempts>0 then coalesce(r.start_waited_at,r.created_at)+interval '1 day' end where id=h;
    insert into public.conversation_run_ends(company_id,conversation_id,run_id,outcome)
     values(r.company_id,r.conversation_id,r.run_id,'failed') on conflict do nothing;
    return;
   end if;
   update public.agent_handovers set state='returning', target_outcome='failed', attempted_at=null, return_started_at=now(),
    session_held_until=case when r.target_attempts>0 then coalesce(r.start_waited_at,r.created_at)+interval '1 day' end where id=h; return;
  end if;
  -- ADR 0014: a Company profile serves its own Company, and no Run starts while its tools are pending. Waits.
  if target.profile ~ '^co-[0-9a-f]{32}$'
   and (target.profile <> public.company_engine_profile(r.company_id) or not public.company_profile_ready(r.company_id)) then return; end if;
  -- ADR 0016: an Agent profile serves its own Agent, on the same terms. Waits.
  if public.agent_profile_refusal(target.profile,r.company_id,target.id) is not null then return; end if;
  update public.agent_handovers set target_attempts=target_attempts+1, attempted_at=now() where id=h returning target_attempts into r.target_attempts;
  if r.answers_person then
   -- The job is the person's own message, whole: a brief longer than the row's 500-character label still reaches its
   -- Agent. The command itself is dropped, since it names the job and not the work.
   select btrim(regexp_replace(m.body,'^\s*/\S+\s*','')) into job from public.conversation_messages m
    where m.conversation_id=r.conversation_id and m.run_id=r.run_id and m.author='person' limit 1;
   asking := 'The person in this chat used a command that is your job.'
    || E'\n\nThe job:\n' || coalesce(nullif(job,''),r.goal)
    || E'\n\nDo the job now, and write the reply they read, in the language they wrote in: what you did, what you found and anything they must know. You cannot ask a question or wait for an approval in this chat, so do what you can with what you have and say plainly in your reply anything you could not do. Write only the reply.';
  else
   -- #477: the asked Agent works with all its own tools, and may hand a part of the job on (hand_to_agent). Nobody but
   -- the Agent that asked reads its chat, so a need from the person goes back in its reply, never as a question here.
   asking := asker || ' in the team is handing you a job in '
    || case when r.conversation_id is null then 'this channel.' else 'one of the team''s chats.' end
    || E'\n\nThe job:\n' || r.goal
    || coalesce(E'\n\nWhat ' || asker || E' knows about the job:\n' || r.context,'')
    || E'\n\nDo the job now. Reply with your result for ' || asker || ': what you did, what you found and anything ' || asker || ' must tell the ' || whom || '.'
    || E' Nobody but ' || asker || ' reads this chat, so do not ask anyone a question here: put anything you need from the ' || whom || ' in your reply, and ' || asker || ' will ask them.';
  end if;
  -- The target works in a session of its own for this chat (its own in the channel), never the asking Agent's: an Agent
  -- on the Company's profile shares Lead's profile, and the asking Agent's session holds only what it was told. An Agent
  -- asked again further down a chain works in that same session, never the Conversation's.
  return query select 'waiting'::text, r.target_attempts, r.company_id, target.profile,
   case when r.conversation_id is not null then md5(r.conversation_id::text||':'||r.to_agent::text)::uuid
    else md5(chan::text||':'||r.to_agent::text)::uuid end,
   asking, target.instructions,
   case when not r.answers_person then (select coalesce(jsonb_agg(jsonb_build_object('name',a.name) order by a.name,a.id),'[]'::jsonb)
    from public.hermes_agents a where a.company_id=r.company_id and a.id<>r.to_agent and a.profile is not null and btrim(a.name)<>'') end;
  return;
 end if;

 if r.state='handing' then
  -- The asked Agent's answer once every job it handed on ended (#477), given up a day after its leg could begin (the
  -- first pass that found every child ended: a chain slower than a day still gets its answer), and failed
  -- when the asked Agent can no longer run or the chain's person may no longer hand work over: its leg ends as failed and
  -- the Agent that asked it hears so. A lost start given up keeps the session held until its window would have ended.
  if r.answer_started_at is null then
   update public.agent_handovers set answer_started_at=now() where id=h returning answer_started_at into began;
   r.answer_started_at:=began; end if;
  if r.answer_started_at < now()-interval '1 day' or target.id is null or target.profile is null or not public.handover_writer(h) then
   update public.agent_handovers set state='returning', target_outcome='failed', target_closed_at=now(), attempted_at=null, return_started_at=now(),
    session_held_until=case when r.answer_attempts>0 then r.answer_started_at+interval '1 day' end where id=h; return;
  end if;
  if target.profile ~ '^co-[0-9a-f]{32}$'
   and (target.profile <> public.company_engine_profile(r.company_id) or not public.company_profile_ready(r.company_id)) then return; end if;
  if public.agent_profile_refusal(target.profile,r.company_id,target.id) is not null then return; end if;
  update public.agent_handovers set answer_attempts=answer_attempts+1, attempted_at=now() where id=h returning answer_attempts into r.answer_attempts;
  select string_agg(case when c.target_outcome='completed' and c.summary is not null
     then E'\n\nWhat ' || coalesce(nullif(btrim(t.name),''),'the agent') || E' answered:\n' || c.summary
     else E'\n\n' || coalesce(nullif(btrim(t.name),''),'The agent') || ' did not finish: it '
      || public.handover_not_finished(c.target_outcome,coalesce(nullif(btrim(t.name),''),'the agent'),'answering') end, '' order by c.id)
   into came
   from public.agent_handovers c left join public.hermes_agents t on t.id=c.to_agent and t.company_id=c.company_id
   where c.parent_id=h;
  asking := 'The agents you handed parts of your job to have answered, or did not finish.'
   || E'\n\nThe job ' || asker || E' gave you:\n' || r.goal
   || coalesce(came,'')
   || E'\n\nWrite your answer for ' || asker || ' now: what you did, what you found and anything ' || asker || ' must tell the ' || whom || '.'
   || ' Put anything you need from the ' || whom || ' in your answer, and ' || asker || ' will ask them. Write only the answer.';
  return query select 'handing'::text, r.answer_attempts, r.company_id, target.profile,
   case when r.conversation_id is not null then md5(r.conversation_id::text||':'||r.to_agent::text)::uuid
    else md5(chan::text||':'||r.to_agent::text)::uuid end,
   asking, target.instructions, null::jsonb;
  return;
 end if;

 -- A command's handover never reaches a follow-up leg: close_handover_target ends it as done. Any row that arrives here
 -- anyway ends as failed, so nothing asks an Engine to report a job no Lead judged.
 if r.answers_person then
  update public.agent_handovers set state='failed', closed_at=now() where id=h;
  insert into public.conversation_run_ends(company_id,conversation_id,run_id,outcome)
   values(r.company_id,r.conversation_id,r.run_id,'failed') on conflict do nothing;
  return;
 end if;

 -- The follow-up leg is given up a day after it began (#354): a start whose answer was lost keeps being asked for within
 -- that window, and after it the leg closes as failed, so the person still learns the job did not reach them. A leg that
 -- began before this column did starts its window now.
 if r.return_started_at is null then
  update public.agent_handovers set return_started_at=now() where id=h returning return_started_at into began;
  r.return_started_at:=began; end if;
 if r.return_started_at < now()-interval '1 day' then
  update public.agent_handovers set state='failed', closed_at=now() where id=h; return; end if;
 if asking_agent.id is null or asking_agent.profile is null then
  update public.agent_handovers set state='failed', closed_at=now() where id=h; return; end if;
 if asking_agent.profile ~ '^co-[0-9a-f]{32}$'
  and (asking_agent.profile <> public.company_engine_profile(r.company_id) or not public.company_profile_ready(r.company_id)) then return; end if;
 if public.agent_profile_refusal(asking_agent.profile,r.company_id,asking_agent.id) is not null then return; end if;
 update public.agent_handovers set return_attempts=return_attempts+1, attempted_at=now() where id=h returning return_attempts into r.return_attempts;
 if r.target_outcome='completed' then
  asking := 'You handed this job to ' || target.name || case when r.conversation_id is null then ' in this channel' else ' in this conversation' end || ', and it has finished.'
   || E'\n\nThe job:\n' || r.goal
   || E'\n\nWhat ' || target.name || E' reported:\n' || coalesce(r.summary,'')
   || case when r.conversation_id is null
     then E'\n\nWrite your reply to the team now, in their language: what came of the job, and what they should know. Write only the reply.'
     else E'\n\nWrite your reply to the person now, in their language: what came of the job, and what they should know. Write only the reply.' end;
 else
  asking := 'You handed this job to ' || target.name || case when r.conversation_id is null then ' in this channel' else ' in this conversation' end || ', and it did not finish: it '
   || public.handover_not_finished(r.target_outcome,target.name,'reporting anything')
   || E'\n\nThe job:\n' || r.goal
   || case when r.conversation_id is null
     then E'\n\nWrite your reply to the team now, in their language: say the job did not finish and why, and what you suggest. Write only the reply.'
     else E'\n\nWrite your reply to the person now, in their language: say the job did not finish and why, and what you suggest. Write only the reply.' end;
 end if;
 return query select 'returning'::text, r.return_attempts, r.company_id, asking_agent.profile,
  case when r.conversation_id is not null then r.conversation_id else md5(chan::text||':'||r.from_agent::text)::uuid end,
  asking, asking_agent.instructions, null::jsonb;
end $_$;

create function public.channel_agent_list(ch uuid) RETURNS TABLE(id uuid, connection_id uuid, name text, main boolean, here_only boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select h.id, h.connection_id, h.name, h.is_default, not public.agent_visible_to(h.company_id, auth.uid(), h.id)
 from public.channels k join public.hermes_agents h on h.company_id=k.company_id
 where k.id=ch and auth.uid() is not null and public.channel_agent(ch, auth.uid(), h.id)
 order by h.is_default desc, h.name, h.id;
$$;
revoke all on function public.channel_agent_list(uuid) from public,anon,authenticated,service_role;
grant execute on function public.channel_agent_list(uuid) to authenticated;

create function public.channel_handover_targets(message bigint) RETURNS TABLE(name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select a.name
 from (select r.* from public.channel_runs r where r.message_id=channel_handover_targets.message and r.outcome is null
   order by r.ordinal limit 1) r
  join public.channel_messages m on m.id=r.message_id and m.author='person'
  join public.hermes_agents a on a.company_id=r.company_id
 where r.agent_id is not null and a.id<>r.agent_id and a.profile is not null and btrim(a.name)<>''
  and public.channel_can_hand_over(m.channel_id,m.person_id,r.agent_id)
 order by a.name, a.id;
$$;
revoke all on function public.channel_handover_targets(bigint) from public,anon,authenticated,service_role;
grant execute on function public.channel_handover_targets(bigint) to service_role;

create function public.conversation_handover_agents(conversation uuid, message_key uuid) RETURNS TABLE(name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select a.name
 from public.conversation_run_reservations r
  join public.hermes_agents a on a.company_id=r.company_id
 where r.conversation_id=conversation_handover_agents.conversation and r.send_key=message_key and r.agent_id is not null
  and a.id<>r.agent_id and a.profile is not null and btrim(a.name)<>'' and public.may_hand_to_agent(r.company_id,r.agent_id,r.person_id)
 order by a.name, a.id;
$$;
revoke all on function public.conversation_handover_agents(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.conversation_handover_agents(uuid,uuid) to service_role;

create function public.good_morning_switch_work() RETURNS TABLE(company_id uuid, agent_id uuid, profile text, name text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
 select s.company_id,a.id,a.profile,a.name from public.good_morning_switches s
 join public.hermes_agents a on a.company_id=s.company_id and a.is_default and a.profile ~ '^(co|ag)-[0-9a-f]{32}$'
 where s.done_at is null order by s.company_id;
$_$;
revoke all on function public.good_morning_switch_work() from public,anon,authenticated,service_role;
grant execute on function public.good_morning_switch_work() to service_role;

create or replace function public.lead_create_agent(conversation uuid, run text, call text, agent_name text, job text, apps text[], template text DEFAULT NULL::text, instructions text DEFAULT NULL::text, own_profile boolean DEFAULT false, own_answers boolean DEFAULT true) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare talk public.conversations; source text; made uuid; held boolean;
 agent uuid:=public.lead_agent_id(conversation,run,call);
begin
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select l.agent_id into made from public.lead_made_agents l where l.conversation_id=conversation and l.run_id=run and l.call_id=call;
 if found then
  -- A closer that raced the one that made the Agent wrote the same fixed set to the same profile and the Engine read it
  -- back (own_profile), so the record it left stays confirmed. One that did not provide it changes nothing: the worker
  -- makes the profile and records it.
  -- The closer wrote the set with sub-agents off (provideAgent), so it confirms only a record whose switch is still off:
  -- an Owner who turned it on meanwhile left the profile pending, and the worker writes their choice.
  if own_profile then update public.agent_profiles p set tools_confirmed=true,tools_pending=false where p.agent_id=made and not p.subagents; end if;
  return jsonb_build_object('state','created','agent',made);
 end if;
 select * into talk from public.conversations where id=conversation;
 if not found or not exists(select 1 from public.conversation_messages m where m.conversation_id=conversation and m.author='person' and m.run_id=run)
  or not (public.may_use_lead_tools(talk.company_id,talk.agent_id,talk.person_id)
   or exists(select 1 from public.lead_agent_requests r where r.conversation_id=conversation and r.run_id=run and r.call_id=call and r.state='made'
    and public.may_use_lead_tools(talk.company_id,talk.agent_id,r.answered_by))) then return jsonb_build_object('state','refused'); end if;
 if not public.agent_fields_valid(agent_name,job,apps,template,instructions) or own_profile is null or own_answers is null then
  return jsonb_build_object('state','invalid'); end if;
 held:=public.company_holds_provider_key(talk.company_id);
 if not held and not own_answers then own_profile:=false; end if;
 select a.profile into source from public.hermes_agents a where a.id=talk.agent_id;
 -- The owner record comes first: the Agent on its profile is checked against it. `own_profile` says the Engine provided
 -- the profile with the fixed set and the read-back matched, so its tools are confirmed; an Agent the Company's held key
 -- put on its own profile without that waits for the worker, which provides it. A Company holding a provider key gives
 -- every Agent its own profile, as before.
 if own_profile or held then
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed,tools_pending) values(agent,talk.company_id,own_profile,not own_profile);
 end if;
 insert into public.hermes_agents(id,company_id,profile,name,requested_by,apps,template,instructions)
  values(agent,talk.company_id,
   case when own_profile or held then public.agent_engine_profile(agent) when source ~ '^ag-[0-9a-f]{32}$' then public.company_engine_profile(talk.company_id) else source end,
   trim(agent_name),talk.person_id,array(select trim(app) from unnest(apps) app),template,
   replace(instructions,'{company}',(select c.name from public.companies c where c.id=talk.company_id))) returning id into made;
 insert into public.lead_made_agents(conversation_id,run_id,call_id,company_id,agent_id) values(conversation,run,call,talk.company_id,made);
 if held and (not own_profile or not own_answers) then insert into public.agent_key_waits(agent_id,company_id) values(made,talk.company_id); end if;
 perform public.log_agent_event(talk.company_id,talk.person_id,(select name from public.people where id=talk.person_id),made,'REQUEST_HERMES_AGENT',
  jsonb_strip_nulls(jsonb_build_object('agent_name',trim(agent_name),'job',trim(job),'conversation_id',conversation,'template',template)));
 return jsonb_build_object('state','created','agent',made);
end $_$;

create or replace function public.may_ask_to_open_agents(c uuid, agent uuid, person uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select public.may_ask_lead_for_agents(c,agent,person)
  and exists(select 1 from public.agents_hidden_from(c,person) h);
$$;

create or replace function public.pin_lead_brief(conversation uuid, message_key uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare held public.conversation_run_reservations; kept public.conversation_run_notes;
begin
 select * into held from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key for update;
 select * into kept from public.conversation_run_notes n where n.conversation_id=conversation and n.send_key=message_key for update;
 if kept.conversation_id is null then return null; end if;
 if kept.lead_brief is null and held.conversation_id is not null and held.start_attempts=0 and held.start_unknown_at is null
  and exists(select 1 from public.hermes_agents a where a.id=held.agent_id and a.company_id=held.company_id and a.is_default) then
  update public.conversation_run_notes n set lead_brief=jsonb_build_object(
   'role',(select m.role from public.members m where m.company_id=held.company_id and m.person_id=held.person_id and m.removed_at is null),
   'owner',(select split_part(p.name,' ',1) from public.members m join public.people p on p.id=m.person_id
     where m.company_id=held.company_id and m.role='owner' and m.removed_at is null order by p.name limit 1),
   'agents',coalesce((select jsonb_agg(jsonb_build_object('name',a.name) order by a.name,a.id)
     from public.hermes_agents a
     where a.company_id=held.company_id and a.id<>held.agent_id and public.agent_visible_to(held.company_id,held.person_id,a.id)),'[]'::jsonb),
   'opening',(select m.body from public.conversation_messages m where m.conversation_id=conversation and m.author='agent' and m.run_id='lead-opening'
     and not exists(select 1 from public.conversation_messages p where p.conversation_id=conversation and p.author='person' and public.written_message(p))),
   'hidden',case when public.may_ask_to_open_agents(held.company_id,held.agent_id,held.person_id) then coalesce((
     select jsonb_agg(jsonb_build_object('job',h.job,'asks',split_part(p.name,' ',1),'role',m.role) order by h.job)
      from (select distinct on (lower(btrim(a.name))) btrim(a.name) job, public.agent_access_named(held.company_id,held.person_id,a.id) named
        from public.agents_hidden_from(held.company_id,held.person_id) a
        order by lower(btrim(a.name)),a.id) h
      join public.people p on p.id=h.named
      join public.members m on m.company_id=held.company_id and m.person_id=h.named),'[]'::jsonb) else '[]'::jsonb end)
   where n.conversation_id=conversation and n.send_key=message_key returning * into kept;
 end if;
 return kept.lead_brief;
end $$;

create or replace function public.pin_run_brief(conversation uuid, message_key uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare held public.conversation_run_reservations; kept public.conversation_run_notes; main boolean;
begin
 select * into held from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key for update;
 select * into kept from public.conversation_run_notes n where n.conversation_id=conversation and n.send_key=message_key for update;
 if kept.conversation_id is null then return null; end if;
 select a.is_default into main from public.hermes_agents a where a.id=held.agent_id and a.company_id=held.company_id;
 if kept.lead_brief is null and held.conversation_id is not null and held.start_attempts=0 and held.start_unknown_at is null and main is not null then
  update public.conversation_run_notes n set lead_brief=jsonb_build_object(
   'main',main,
   'self',held.profile,
   'role',(select m.role from public.members m where m.company_id=held.company_id and m.person_id=held.person_id and m.removed_at is null),
   'owner',(select split_part(p.name,' ',1) from public.members m join public.people p on p.id=m.person_id
     where m.company_id=held.company_id and m.role='owner' and m.removed_at is null order by p.name limit 1),
   'agents',coalesce((select jsonb_agg(jsonb_build_object('name',a.name,'role',a.template,
      'board',case when a.profile is not null and (a.is_default or a.profile=public.agent_engine_profile(a.id)) then a.profile end) order by a.name,a.id)
     from public.hermes_agents a
     where a.company_id=held.company_id and a.id<>held.agent_id and public.agent_visible_to(held.company_id,held.person_id,a.id)),'[]'::jsonb),
   'opening',case when main then (select m.body from public.conversation_messages m where m.conversation_id=conversation and m.author='agent' and m.run_id='lead-opening'
     and not exists(select 1 from public.conversation_messages p where p.conversation_id=conversation and p.author='person' and public.written_message(p))) end,
   'hidden',case when main and public.may_ask_to_open_agents(held.company_id,held.agent_id,held.person_id) then coalesce((
     select jsonb_agg(jsonb_build_object('job',h.job,'asks',split_part(p.name,' ',1),'role',m.role) order by h.job)
      from (select distinct on (lower(btrim(a.name))) btrim(a.name) job, public.agent_access_named(held.company_id,held.person_id,a.id) named
        from public.agents_hidden_from(held.company_id,held.person_id) a
        order by lower(btrim(a.name)),a.id) h
      join public.people p on p.id=h.named
      join public.members m on m.company_id=held.company_id and m.person_id=h.named),'[]'::jsonb) else '[]'::jsonb end)
   where n.conversation_id=conversation and n.send_key=message_key returning * into kept;
 end if;
 return kept.lead_brief;
end $$;

alter table public.hermes_agents drop constraint hermes_agents_speciality_check;
alter table public.hermes_agents drop column speciality;
