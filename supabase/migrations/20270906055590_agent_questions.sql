-- #5559 (ADR 0102): a question an Agent leaves for one person, which waits in that person's Inbox until it is answered, withdrawn, or
-- its day passes. What is asked of a person, by whom, and what they answered is about people, so it is gtmworks's (ADR 0033, ADR 0039);
-- it holds only what the Agent gave its tool, and no message of the Engine's. Nobody reads or writes the table by itself: a person
-- goes through the functions below as themselves, an Agent through agent_question_for_agent, which the server alone may call.
create table public.agent_questions (
 id bigint generated always as identity primary key,
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 agent_id uuid not null,
 conversation_id uuid references public.conversations(id) on delete cascade,
 key text not null constraint agent_questions_key_check check (char_length(key) between 8 and 200),
 question text not null constraint agent_questions_question_check check (char_length(btrim(question)) between 1 and 500),
 facts text[] not null default '{}' constraint agent_questions_facts_check check (cardinality(facts) <= 3),
 answers text[] not null constraint agent_questions_answers_check check (cardinality(answers) between 2 and 4),
 pick text not null,
 reason text not null constraint agent_questions_reason_check check (char_length(btrim(reason)) between 1 and 500),
 closes_on date,
 closes_at timestamptz,
 version integer not null default 1,
 changed text constraint agent_questions_changed_check check (char_length(btrim(changed)) between 1 and 500),
 worded_at timestamptz not null default now(),
 asked_at timestamptz not null default now(),
 snoozed_until timestamptz,
 state text not null default 'open' constraint agent_questions_state_check check (state in ('open','answered','withdrawn')),
 answer text,
 answered_in text constraint agent_questions_answered_in_check check (answered_in in ('inbox','chat')),
 why text constraint agent_questions_why_check check (char_length(btrim(why)) between 1 and 500),
 ended_at timestamptz,
 told_turn text,
 sending uuid,
 sending_answer text,
 sending_since timestamptz,
 unique (company_id, key),
 foreign key (company_id, agent_id) references public.hermes_agents(company_id, id) on delete cascade,
 constraint agent_questions_pick_check check (pick = any(answers)),
 constraint agent_questions_day_check check ((closes_on is null) = (closes_at is null)),
 constraint agent_questions_end_check check ((state = 'open') = (ended_at is null) and (state = 'answered') = (answer is not null) and (state = 'answered') = (answered_in is not null) and (state = 'withdrawn') = (why is not null)),
 constraint agent_questions_sending_check check ((sending is null) = (sending_since is null) and (sending is null) = (sending_answer is null))
);
comment on table public.agent_questions is 'What an Agent asked one person and left in their Inbox (#5559, ADR 0102): the question as the Agent gave it, the chat it came from (none for a Team chat), the day it closes with nothing done, and how it ended. `version` counts its wordings, so an answer is for the words that were read; `sending` is the one answer on its way to the chat.';
create index agent_questions_person on public.agent_questions(company_id, person_id, state);
create index agent_questions_agent on public.agent_questions(company_id, agent_id);
create index agent_questions_people on public.agent_questions(person_id);
create index agent_questions_conversation on public.agent_questions(conversation_id);
alter table public.agent_questions enable row level security;
revoke all on public.agent_questions from public, anon, authenticated, service_role;

-- Whose message a Turn answers, for every tool that acts by a person's right (#5051, #5559): the plugin says which message that is, the
-- database whose. `chat` is the private Conversation, none for a Team chat; `person` is none for a Turn no one person began.
create function public.agent_turn(c uuid, who jsonb, out chat uuid, out person uuid) language plpgsql stable security definer set search_path = '' as $$
declare o public.conversations;
begin
 person := (who ->> 'person')::uuid;
 if person is not null or jsonb_typeof(who -> 'sessions') is distinct from 'array' then return; end if;
 select v.* into o from jsonb_array_elements_text(who -> 'sessions') with ordinality as asked(session,place)
  join public.conversations v on v.company_id = c and v.hermes_session_id = asked.session order by asked.place limit 1;
 chat := o.id;
 if (who ->> 'asked')::boolean is false then return; end if;
 -- The message's own writer, who may be another than the Conversation's person (#3903); one with no record is that person's,
 -- unless somebody else's message there is still waiting to be known by its row.
 select w.person_id into person from public.conversation_writers w where w.conversation_id = chat
   and (w.message_uid = who ->> 'uid' or w.message_row = (who ->> 'row')::bigint and (w.message_uid is null or who ->> 'uid' is null)) order by w.created_at desc limit 1;
 if person is null and not exists(select 1 from public.conversation_writers w where w.conversation_id = chat and w.person_id <> o.person_id
   and w.message_row is null and w.message_uid is null and w.created_at > now() - interval '1 day') then person := o.person_id; end if;
end $$;
revoke all on function public.agent_turn(uuid,jsonb) from public, anon, authenticated, service_role;

-- As it was (#5427), but for whose Turn it is, which agent_turn now says.
create or replace function public.whiteboard_for_agent(who jsonb, call text, args jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
 c uuid := (who ->> 'company')::uuid; agent uuid; person uuid := (who ->> 'person')::uuid; answer jsonb; b uuid := (args ->> 'b')::uuid; chat uuid;
 was jsonb; head jsonb; board public.whiteboards; things jsonb;
 routine text := who ->> 'routine'; of_run text := who -> 'sessions' ->> 0; allowed public.standing_permissions; stands text; turn_of text := args ->> 'turn'; one jsonb; closed int := 0;
 reader text := current_setting('request.jwt.claim.sub',true);
begin
 select a.id into agent from public.hermes_agents a where a.company_id = c and a.profile = who ->> 'profile';
 if agent is null then raise exception 'whiteboardNotAnAgent' using errcode = '42501'; end if;
 -- Whose the message is that the Turn answers (public.agent_turn): the person given, or the writer of a private Conversation's message.
 if person is null and jsonb_typeof(who -> 'sessions') = 'array' then
  select t.chat, t.person into chat, person from public.agent_turn(c, who) t;
  if (who ->> 'asked')::boolean is false then
   -- Words nobody wrote in one person's own chat, or two people's together: a board made of them would be the whole Company's to read.
   if (chat is not null or (who ->> 'mixed')::boolean) and call = 'whiteboard_make' then raise exception 'whiteboardNotAsked' using errcode = '42501'; end if;
  -- A chat whose person cannot be told is nobody's to act for, and not the Company's either.
  elsif person is null then raise exception 'whiteboardNobody' using errcode = '42501'; end if;
 end if;
 -- A Routine's own Run (#5427, ADR 0100): what an Administrator allowed that Routine on the one board asked about, looked up in this
 -- very call. The board first and then the permission, as deleting a board takes them, so neither waits for the other.
 if routine is not null and person is null and call not in ('whiteboard_list','whiteboard_make','whiteboard_permissions','whiteboard_run_ended') then
  if call in ('whiteboard_apply','whiteboard_archive') then perform 1 from public.whiteboards w where w.id = b for update; end if;
  select p.* into allowed from public.standing_permissions p join public.standing_permission_routines r on r.permission_id = p.id and r.routine_id = routine
   where p.company_id = c and p.agent_id = agent and p.board_id = coalesce(b,(who ->> 'board')::uuid) and public.standing_permission_holds(p) for update of p;
  if allowed.id is not null then
   stands := public.standing_permission_refuses(allowed,who);
   -- Answered and not raised, for that the Administrator was told of it is written in this step too.
   if stands is not null then return jsonb_build_object('refused',stands); end if;
   if call = 'whiteboard_archive' then raise exception 'whiteboardPermissionActs' using errcode = '42501'; end if;
   if call = 'whiteboard_apply' then
    if not allowed.writes then raise exception 'whiteboardPermissionReads' using errcode = '42501'; end if;
    -- Its first branch settles which way a board grows; its name is a person's.
    if exists(select 1 from jsonb_array_elements(args -> 'acts') a where a ->> 'op' = 'remove' or a ->> 'op' = 'board' and a -> 'set' ? 'title') then
     raise exception 'whiteboardPermissionActs' using errcode = '42501'; end if;
   end if;
   -- By the giver's right on this board, and the Run and its sub-agents are one turn there, which one press takes back.
   person := allowed.given_by; turn_of := of_run;
   if call in ('whiteboard_changes','whiteboard_apply') then
    update public.standing_permissions set last_used_at = now() where id = allowed.id;
    insert into public.standing_permission_runs(permission_id,company_id,run,routine_id,routine_name) values (allowed.id,c,of_run,routine,public.routine_name(who))
     on conflict (permission_id,run) do update set last_at = now();
   end if;
  end if;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(person::text,''),true),
  set_config('gtmworks.whiteboard_agent',agent::text,true), set_config('gtmworks.whiteboard_company',c::text,true);
 case call
 when 'whiteboard_list', 'whiteboard_permissions' then
  answer := case call when 'whiteboard_list' then public.whiteboard_list(c) else '[]'::jsonb end;
  -- And the boards this Routine was allowed, as their givers see them; none of a giver's other boards.
  if routine is not null and person is null then
   for allowed in select p.* from public.standing_permissions p join public.standing_permission_routines r on r.permission_id = p.id and r.routine_id = routine
     where p.company_id = c and p.agent_id = agent and public.standing_permission_holds(p) order by p.given_at, p.id loop
    if public.standing_permission_refuses(allowed,who) is not null then closed := closed + 1; continue; end if;
    perform set_config('request.jwt.claim.sub',allowed.given_by::text,true);
    select l || jsonb_build_object('mine',false,'permission',jsonb_strip_nulls(jsonb_build_object('writes',allowed.writes,'words',allowed.words))) into one
     from jsonb_array_elements(public.whiteboard_list(c)) l where l ->> 'id' = allowed.board_id::text;
    select coalesce(jsonb_agg(l),'[]'::jsonb) || coalesce(one,'[]'::jsonb) into answer from jsonb_array_elements(answer) l where l ->> 'id' <> allowed.board_id::text;
   end loop;
  end if;
  if call = 'whiteboard_permissions' then answer := jsonb_build_object('boards',answer,'closed',closed); end if;
 when 'whiteboard_run_ended' then
  perform public.standing_permission_line(n) from public.standing_permission_runs n join public.standing_permissions p on p.id = n.permission_id
   where p.company_id = c and p.agent_id = agent and n.run = of_run and n.routine_id = routine and n.logged_at is null;
 -- Who the person is, and what the database answers for them where the work a node is joined to is read (lib/whiteboards/works.mjs).
 when 'whiteboard_who' then select jsonb_build_object('agent',agent,'person',person,'slug',k.slug)
   || case when allowed.id is null then '{}'::jsonb else jsonb_build_object('permission',jsonb_build_object('writes',allowed.writes)) end into answer from public.companies k where k.id = c;
 -- The board a change was made on, when its key is already spent.
 when 'whiteboard_spent' then select to_jsonb(d.board_id) into answer from public.whiteboard_agent_changes d where d.company_id = c and d.key in (args ->> 'key',(args ->> 'key') || '.archived') limit 1;
 when 'company_app_agents' then select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into answer from public.company_app_agents(c) r;
 when 'company_engine_target' then select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into answer from public.company_engine_target(c) r;
 when 'plan_board_turned_on' then answer := to_jsonb(public.plan_board_turned_on(c));
 when 'whiteboard_changes' then answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0));
 when 'whiteboard_kinds' then answer := public.whiteboard_kinds(b,array(select value::uuid from jsonb_array_elements_text(args -> 'ids')));
 when 'whiteboard_archive' then
  board := public.whiteboard_to_change(b);
  if not exists(select 1 from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key') then
   perform public.whiteboard_archive(b,true);
   -- Part of what the turn did, so taking the turn back restores the board.
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> turn_of and d.deed is not null;
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed) values (c,args ->> 'key',b,agent,turn_of,'{"things":[],"board":null,"archived":true}');
  end if;
 when 'whiteboard_make' then
  perform pg_advisory_xact_lock(hashtextextended(c::text || (args ->> 'key'),5051));
  select d.board_id into b from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key';
  if b is null then
   b := public.whiteboard_make(c);
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn) values (c,args ->> 'key',b,agent,turn_of);
  end if;
  answer := to_jsonb(b);
 when 'whiteboard_apply' then
  board := public.whiteboard_to_change(b);
  if exists(select 1 from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key') then
   answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0)) || '{"repeated":true}';
  else
   -- The words of a node are worked out from what the Agent was told: on a board that changed since it was read they are worked out again.
   if (args ->> 'read')::bigint <> board.seq then raise exception 'whiteboardMoved' using errcode = '55000'; end if;
   select coalesce(jsonb_object_agg(i.id,to_jsonb(i)),'{}'::jsonb) into was from public.whiteboard_items i where i.board_id = b and not i.removed;
   answer := public.whiteboard_apply(b,args -> 'acts',coalesce((args ->> 'since')::bigint,0));
   select jsonb_agg(jsonb_build_object('id',i.id,'from',public.whiteboard_thing(was -> i.id::text),'to',case when not i.removed then public.whiteboard_thing(to_jsonb(i)) end))
    into things from public.whiteboard_items i join public.whiteboards w on w.id = i.board_id where i.board_id = b and i.seq = w.seq and (not i.removed or was ? i.id::text);
   select case when w.title is distinct from board.title or w.grows is distinct from board.grows then
     jsonb_build_object('from',jsonb_build_object('title',board.title,'grows',board.grows),'to',jsonb_build_object('title',w.title,'grows',w.grows)) end into head
    from public.whiteboards w where w.id = b;
   -- Only the last turn on a board is taken back, so only its changes keep what was there; a key is good for two days.
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> turn_of and d.deed is not null;
   delete from public.whiteboard_agent_changes d where d.board_id = b and d.deed is null and d.at < now() - interval '2 days';
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed)
    values (c,args ->> 'key',b,agent,turn_of,jsonb_build_object('things',coalesce(things,'[]'::jsonb),'board',head));
   if allowed.id is not null then perform public.standing_permission_did(allowed,of_run,args -> 'did'); end if;
   answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0));
  end if;
 else raise exception 'whiteboardInvalid' using errcode = '22023';
 end case;
 -- What the page would let the giver do is not what the Routine was allowed.
 if allowed.id is not null and call in ('whiteboard_changes','whiteboard_apply') then
  answer := jsonb_set(answer,'{board}',(answer -> 'board') || jsonb_build_object('mine',false,'restores',false) || case when allowed.writes then '{}'::jsonb else '{"edits":false}'::jsonb end); end if;
 perform set_config('request.jwt.claim.sub',coalesce(reader,''),true), set_config('gtmworks.whiteboard_agent','',true), set_config('gtmworks.whiteboard_company','',true);
 return answer;
end $$;;

-- Whether a question is this person's to see now: theirs, while they are a Member who may see the Agent and open the chat it came from.
-- A Member who was removed, or may no longer see the Agent, has none of it; it is there again when they are back.
create function public.agent_question_is_theirs(q public.agent_questions, person uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select q.person_id = person
  and exists(select 1 from public.members m where m.company_id = q.company_id and m.person_id = person and m.removed_at is null)
  and public.agent_visible_to(q.company_id, person, q.agent_id)
  and (q.conversation_id is null or public.conversation_can_act(q.company_id, q.conversation_id, person));
$$;
revoke all on function public.agent_question_is_theirs(public.agent_questions,uuid) from public, anon, authenticated, service_role;
-- A question as it stands now. One whose day passed is closed by that alone, and one whose answer the chat took is answered though the
-- server stopped before it could say so (its message has a writer's row): nothing has to run for either, so nothing can miss it. While
-- nobody can tell whether an answer went, its day closes nothing.
create function public.agent_question_now(q public.agent_questions) returns public.agent_questions language plpgsql stable security definer set search_path = '' as $$
begin
 if q.state = 'open' and q.sending_since <= now() - interval '5 minutes' and exists(select 1 from public.conversation_writers w where w.conversation_id = q.conversation_id and w.send_key = q.sending) then
  q.state := 'answered'; q.answer := q.sending_answer; q.answered_in := 'inbox'; q.ended_at := q.sending_since; q.sending := null; q.sending_answer := null; q.sending_since := null;
 elsif q.state = 'open' and q.sending is null and q.closes_at <= now() then q.state := 'closed'; q.ended_at := q.closes_at; end if;
 return q;
end $$;
revoke all on function public.agent_question_now(public.agent_questions) from public, anon, authenticated, service_role;
create function public.agent_question_stands(q public.agent_questions) returns text language sql stable security definer set search_path = '' as $$ select (public.agent_question_now(q)).state $$;
revoke all on function public.agent_question_stands(public.agent_questions) from public, anon, authenticated, service_role;
-- The question as a card shows it.
create function public.agent_question_card(asked public.agent_questions) returns jsonb language sql stable security definer set search_path = '' as $$
 select jsonb_strip_nulls(jsonb_build_object('id',q.id,'version',q.version,'agent',(select jsonb_build_object('id',a.id,'name',a.name) from public.hermes_agents a where a.id = q.agent_id),
  'conversation',q.conversation_id,'question',q.question,'facts',to_jsonb(q.facts),'answers',to_jsonb(q.answers),'pick',q.pick,'reason',q.reason,'closes_on',q.closes_on,'closes_at',q.closes_at,
  'changed',q.changed,'asked_at',q.asked_at,'state',q.state,'answer',q.answer,'answered_in',q.answered_in,'why',q.why,'ended_at',q.ended_at,
  -- An answer that may be in the chat: the server that sent it stopped before it could say.
  'held',case when q.sending_since <= now() - interval '5 minutes' then q.sending_answer end))
 from public.agent_question_now(asked) q;
$$;
revoke all on function public.agent_question_card(public.agent_questions) from public, anon, authenticated, service_role;

-- What waits on the person signed in, newest first. One they put off is not among it until its time comes.
create function public.agent_questions_waiting(c uuid) returns table(id bigint, question text, asked_by text, conversation_id uuid, asked_at timestamptz, card jsonb)
language sql stable security definer set search_path = '' as $$
 select q.id, q.question, a.name, q.conversation_id, q.asked_at, public.agent_question_card(q)
  from public.agent_questions q join public.hermes_agents a on a.company_id = q.company_id and a.id = q.agent_id
  where q.company_id = c and q.person_id = auth.uid() and public.agent_question_stands(q) = 'open'
   and (q.snoozed_until is null or q.snoozed_until <= now()) and public.agent_question_is_theirs(q, auth.uid())
  order by q.asked_at desc, q.id desc;
$$;
revoke all on function public.agent_questions_waiting(uuid) from public, anon, service_role;
grant execute on function public.agent_questions_waiting(uuid) to authenticated;
-- Those that ended, newest first; the last two hundred, for Done is read with every page.
create function public.agent_questions_done(c uuid) returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(d.card order by d.at desc, d.id desc),'[]'::jsonb) from (
  select q.id, (public.agent_question_now(q)).ended_at as at, public.agent_question_card(q) as card from public.agent_questions q
   where q.company_id = c and q.person_id = auth.uid() and public.agent_question_stands(q) <> 'open' and public.agent_question_is_theirs(q, auth.uid())
   order by 2 desc, q.id desc limit 200) d;
$$;
revoke all on function public.agent_questions_done(uuid) from public, anon, service_role;
grant execute on function public.agent_questions_done(uuid) to authenticated;
-- The questions a chat draws at the end of its replies, for whoever may read that chat: whose each is, and how it stands.
create function public.agent_questions_in_chat(c uuid, ids bigint[]) returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(case when q.person_id = auth.uid() then public.agent_question_card(q)
   -- What its person said in another chat, and why the Agent took it back there, is not this chat's to read.
   else public.agent_question_card(q) - '{why,held,changed}'::text[] - case when q.answered_in = 'chat' then 'answer' else '' end end
   || jsonb_build_object('mine',q.person_id = auth.uid(),'person',p.name) order by q.id),'[]'::jsonb)
  from public.agent_questions q join public.people p on p.id = q.person_id
  where q.company_id = c and q.id = any(ids) and public.is_member(c) and public.can_see_agent(c, q.agent_id)
   and (q.conversation_id is null or public.conversation_can_act(c, q.conversation_id, auth.uid()));
$$;
revoke all on function public.agent_questions_in_chat(uuid,bigint[]) from public, anon, service_role;
grant execute on function public.agent_questions_in_chat(uuid,bigint[]) to authenticated;

-- A person's answer from the Inbox, before it is sent: only for the words they read (`read`, the version their card showed), and only
-- one at a time. What it answers is what the page does next: `send` under the key given, `changed` with the words as they are now,
-- `busy` while an answer is on its way, `held` when another one may be in the chat, `over` when the question ended.
create function public.answer_agent_question(asked bigint, read integer, said text, send uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare q public.agent_questions; key uuid := send;
begin
 if btrim(coalesce(said,'')) = '' or read is null or send is null then raise exception 'questionInvalid' using errcode = '22023'; end if;
 select a.* into q from public.agent_questions a where a.id = asked for update;
 if q.id is null or not public.agent_question_is_theirs(q, auth.uid()) then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
 if not public.conversation_can_write(q.company_id, auth.uid()) then raise exception 'questionReadOnly' using errcode = '42501'; end if;
 if q.sending is not null then
  if q.sending_since > now() - interval '5 minutes' then return jsonb_build_object('state','busy'); end if;
  -- Nobody can tell whether that answer went, so no other goes after it: the same one is sent again under its own key, which starts one
  -- Turn however often it is sent.
  if public.agent_question_stands(q) = 'open' then
   if q.sending_answer <> said then return jsonb_build_object('state','held','question',public.agent_question_card(q)); end if;
   key := q.sending;
  end if;
 end if;
 if public.agent_question_stands(q) <> 'open' then return jsonb_build_object('state','over','question',public.agent_question_card(q)); end if;
 if q.version <> read then return jsonb_build_object('state','changed','question',public.agent_question_card(q)); end if;
 update public.agent_questions a set sending = key, sending_answer = said, sending_since = now() where a.id = q.id;
 return jsonb_build_object('state','send','key',key,'company',q.company_id,'question',public.agent_question_card(q));
end $$;
revoke all on function public.answer_agent_question(bigint,integer,text,uuid) from public, anon, service_role;
grant execute on function public.answer_agent_question(bigint,integer,text,uuid) to authenticated;
-- What became of that answer, as the server that sent it says: the question ends with it, or waits again when the chat did not take it.
create function public.agent_question_sent(asked bigint, send uuid, went boolean) returns void language sql security definer set search_path = '' as $$
 update public.agent_questions a set sending = null, sending_answer = null, sending_since = null,
   state = case when went then 'answered' else a.state end, answer = case when went then a.sending_answer end,
   answered_in = case when went then 'inbox' end, ended_at = case when went then now() end
  where a.id = asked and a.sending = send and a.state = 'open';
$$;
revoke all on function public.agent_question_sent(bigint,uuid,boolean) from public, anon, authenticated;
grant execute on function public.agent_question_sent(bigint,uuid,boolean) to service_role;
-- Put off to the next day: two days at most, so no press puts one away for good, and never past the day it closes on.
create function public.put_off_agent_question(asked bigint, until timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare q public.agent_questions;
begin
 select a.* into q from public.agent_questions a where a.id = asked for update;
 if q.id is null or not public.agent_question_is_theirs(q, auth.uid()) then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
 if public.agent_question_stands(q) <> 'open' then return false; end if;
 if until is null or until <= now() or until > now() + interval '2 days' then raise exception 'questionInvalid' using errcode = '22023'; end if;
 if until >= q.closes_at then raise exception 'questionClosesFirst' using errcode = '22023'; end if;
 update public.agent_questions a set snoozed_until = until where a.id = q.id;
 return true;
end $$;
revoke all on function public.put_off_agent_question(bigint,timestamptz) from public, anon, service_role;
grant execute on function public.put_off_agent_question(bigint,timestamptz) to authenticated;

-- What an Agent does with its questions (gtmworks's plugin, gtmworks-plugin/questions.py), each under the person whose message its Turn
-- answers and no other: it leaves one for that person, and changes, withdraws and closes only its own to that person.
create function public.agent_question_for_agent(who jsonb, call text, args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
 c uuid := (who ->> 'company')::uuid; me public.hermes_agents; chat uuid; person uuid; own boolean; q public.agent_questions; began timestamptz := (args ->> 'began')::timestamptz;
 given_facts text[] := array(select jsonb_array_elements_text(coalesce(args -> 'facts','[]'::jsonb))); given_answers text[] := array(select jsonb_array_elements_text(coalesce(args -> 'answers','[]'::jsonb)));
 day date := (args ->> 'closes_on')::date; day_ends timestamptz := (args ->> 'closes_at')::timestamptz; open jsonb; closed jsonb; more int; elsewhere int; sent timestamptz;
begin
 select a.* into me from public.hermes_agents a where a.company_id = c and a.profile = who ->> 'profile';
 if me.id is null then raise exception 'questionNotAnAgent' using errcode = '42501'; end if;
 select t.chat, t.person into chat, person from public.agent_turn(c, who) t;
 if person is null then
  if call = 'begun' then return '{}'::jsonb; end if;
  raise exception 'questionNobody' using errcode = '42501';
 end if;
 if call = 'begun' then
  -- A chat others read is told only what was left in it, and of the rest how many: the words of a question are its person's (ADR 0072).
  own := exists(select 1 from public.conversations v where v.id = chat and v.person_id = person);
  with mine as (select q, q.agent_id = me.id as by_me, own or q.agent_id = me.id and q.conversation_id is not distinct from chat as said from public.agent_questions q
    where q.company_id = c and q.person_id = person and (q.agent_id = me.id or me.is_default) and public.agent_question_is_theirs(q, person) and public.agent_question_stands(q) = 'open'),
   shown as (select m.*, row_number() over (order by m.by_me desc, (m.q).asked_at desc, (m.q).id desc) as place from mine m where m.said)
  select coalesce((select jsonb_agg(public.agent_question_card(s.q) || jsonb_build_object('yours',s.by_me) order by s.place) from shown s where s.place <= 20),'[]'::jsonb),
   (select count(*) from shown s where s.place > 20), (select count(*) from mine m where not m.said) into open, more, elsewhere;
  -- One whose day passed is told once, to the Agent that left it: a Turn that asks again is told again, a later one is not.
  with told as (update public.agent_questions q set told_turn = args ->> 'turn' where q.company_id = c and q.person_id = person and q.agent_id = me.id
     and public.agent_question_stands(q) = 'closed' and (own or q.conversation_id is not distinct from chat) and (q.told_turn is null or q.told_turn = args ->> 'turn') returning q.*)
  select coalesce(jsonb_agg(public.agent_question_card(t::public.agent_questions) order by t.id),'[]'::jsonb) into closed from told t;
  return jsonb_build_object('open',open,'more',more,'elsewhere',elsewhere,'closed',closed);
 end if;
 if not public.conversation_can_write(c, person) or not public.agent_visible_to(c, person, me.id) then raise exception 'questionNotMember' using errcode = '42501'; end if;
 if began is null then raise exception 'questionInvalid' using errcode = '22023'; end if;
 if day_ends <= now() then raise exception 'questionDayPassed' using errcode = '22023'; end if;
 if call = 'leave' then
  insert into public.agent_questions(company_id,person_id,agent_id,conversation_id,key,question,facts,answers,pick,reason,closes_on,closes_at)
   values (c,person,me.id,chat,args ->> 'key',args ->> 'question',given_facts,given_answers,args ->> 'pick',args ->> 'reason',day,day_ends)
   on conflict (company_id,key) do nothing returning * into q;
  if q.id is null then select a.* into q from public.agent_questions a where a.company_id = c and a.key = args ->> 'key' and a.person_id = person and a.agent_id = me.id; end if;
  if q.id is null then raise exception 'questionInvalid' using errcode = '22023'; end if;
  return public.agent_question_card(q);
 end if;
 select a.* into q from public.agent_questions a where a.id = (args ->> 'id')::bigint and a.company_id = c and a.agent_id = me.id and a.person_id = person for update;
 if q.id is null then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
 -- Told as it ended, and not as an error of the Agent's: what it wanted done has nothing left to be done to.
 if public.agent_question_stands(q) <> 'open' then return public.agent_question_card(q) || '{"over":true}'::jsonb; end if;
 -- Its person pressed an answer a moment ago, for the words as they are: it comes as their message.
 if q.sending_since > now() - interval '5 minutes' then raise exception 'questionAnswering' using errcode = '55000'; end if;
 case call
 when 'change' then
  -- A Team chat's readers see its words, so they are written where the Agent answers those readers, and not from a private chat.
  if q.conversation_id is null and chat is not null then raise exception 'questionInTeamChat' using errcode = '42501'; end if;
  -- The same words are no change: the call was sent twice.
  if (q.question,q.facts,q.answers,q.pick,q.reason,q.closes_on) is distinct from (args ->> 'question',given_facts,given_answers,args ->> 'pick',args ->> 'reason',day) then
   update public.agent_questions a set question = args ->> 'question', facts = given_facts, answers = given_answers, pick = args ->> 'pick', reason = args ->> 'reason',
     closes_on = day, closes_at = day_ends, version = a.version + 1, changed = args ->> 'changed', worded_at = now(), sending = null, sending_answer = null, sending_since = null where a.id = q.id returning a.* into q;
  end if;
 when 'withdraw' then
  update public.agent_questions a set state = 'withdrawn', why = args ->> 'why', ended_at = now(), sending = null, sending_answer = null, sending_since = null where a.id = q.id returning a.* into q;
 when 'answered' then
  -- A yes is for the words that were read: only a message sent after they were written can answer them, and one that waited in the
  -- queue behind another Turn was sent before its own Turn began.
  select min(w.created_at) into sent from public.conversation_writers w where w.conversation_id = chat and w.person_id = person and (w.message_uid = who ->> 'uid' or w.message_row = (who ->> 'row')::bigint and (w.message_uid is null or who ->> 'uid' is null));
  if least(began,sent) <= q.worded_at then raise exception 'questionNotAnswered' using errcode = '55000'; end if;
  update public.agent_questions a set state = 'answered', answer = args ->> 'answer', answered_in = 'chat', ended_at = now(), sending = null, sending_answer = null, sending_since = null where a.id = q.id returning a.* into q;
 else raise exception 'questionInvalid' using errcode = '22023';
 end case;
 return public.agent_question_card(q);
end $$;
revoke all on function public.agent_question_for_agent(jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.agent_question_for_agent(jsonb,text,jsonb) to service_role;

-- Both as they were, with the questions in them.
create or replace function public.waiting_list(c uuid) RETURNS TABLE(kind text, id bigint, title text, body text, asked_by text, card_id bigint, conversation_id uuid, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    SET plan_cache_mode TO 'force_generic_plan'
    AS $$
#variable_conflict use_column
begin
 return query select * from (
  select i.kind, i.id, i.title, i.body, i.asked_by, i.card_id, i.conversation_id, i.created_at
   from public.waiting_items i
   where i.company_id=c and i.person_id=auth.uid() and i.resolved_at is null
    and i.agent_rule_id is null and i.channel_message_id is null and i.note_id is null
    and i.kind not in ('question','hand','permission')
  union all
  select 'agent_key'::text, k.id, g.name, ''::text, ''::text, null::bigint, null::uuid, k.created_at
   from public.agent_key_waits k
   join public.hermes_agents g on g.company_id=k.company_id and g.id=k.agent_id
   where k.company_id=c and public.agent_key_waits_shown(c)
  union all
  -- The questions Agents left for this person (#5559): each is one of what waits, so every count of it holds them.
  select 'agent_question'::text, q.id, q.question, ''::text, q.asked_by, null::bigint, q.conversation_id, q.asked_at
   from public.agent_questions_waiting(c) q
 ) x(kind,id,title,body,asked_by,card_id,conversation_id,created_at)
 order by created_at desc, id desc;
end $$;;
create or replace function public.company_page_reads(s text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
 select jsonb_build_object(
  'company',c.id,
  'person',auth.uid(),
  'members',(select coalesce(jsonb_agg(jsonb_build_object('person_id',m.person_id,'role',m.role,
    'people',(select jsonb_build_object('id',p.id,'name',p.name,'photo',p.photo) from public.people p where p.id=m.person_id))),'[]'::jsonb)
   from public.members m where m.company_id=c.id and m.removed_at is null),
  'install_owner',public.is_install_owner(),
  'agents',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'connection_id',a.connection_id,'name',a.name,'is_default',a.is_default,
    'requested_by',a.requested_by,'requester_opened_at',a.requester_opened_at) order by a.name),'[]'::jsonb)
   from public.hermes_agents a where a.company_id=c.id),
  'looks',(select coalesce(jsonb_agg(jsonb_build_object('agent_id',l.agent_id,'shape',l.shape,'colour',l.colour,'temperament',l.temperament,
    'kept_name',l.kept_name,'auto_shape',l.auto_shape,'auto_colour',l.auto_colour,'auto_temperament',l.auto_temperament,
    'picked_shape',l.picked_shape,'picked_colour',l.picked_colour,'picked_temperament',l.picked_temperament,'changed_at',l.changed_at)),'[]'::jsonb)
   from public.agent_looks l where l.company_id=c.id),
  'faces',(select coalesce(jsonb_agg(to_jsonb(f)-'n' order by n),'[]'::jsonb) from public.agent_face_states(c.id) with ordinality f(agent,state,working,waiting,failed_at,failed_conversation,failed_channel,failed_card,last_work_at,created_at,woken_at,n)),
  'conversations',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'agent_id',v.agent_id,'agent_name',v.agent_name,'hermes_session_id',v.hermes_session_id,
    'created_at',v.created_at,'last_message_at',v.last_message_at,'pinned_at',v.pinned_at,'read_at',v.read_at,
    'snoozed_until',v.snoozed_until,'snoozed_at',v.snoozed_at) order by v.created_at desc,v.id desc),'[]'::jsonb)
   from public.conversations v where v.company_id=c.id and v.agent_id is not null and v.person_id=auth.uid()),
  'seen',(select coalesce(jsonb_agg(to_jsonb(g)-'n' order by n),'[]'::jsonb) from public.company_app_agents(c.id) with ordinality g(agent,name,connection,profile,main,own,n)),
  'team_opened',(select coalesce(jsonb_agg(to_jsonb(t)-'n' order by n),'[]'::jsonb) from public.team_chat_opened(c.id) with ordinality t(agent,opened_at,n)),
  'addons_on',to_jsonb(public.addons_on(c.id)),
  'sidebar_view',public.sidebar_view_kept(c.id),
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,n)),
  'done',(select coalesce(jsonb_agg(jsonb_build_object('kind',i.kind,'id',i.id,'title',i.title,'body',i.body,'asked_by',i.asked_by,
    'card_id',i.card_id,'conversation_id',i.conversation_id,'created_at',i.created_at,'resolved_at',i.resolved_at)
    order by i.resolved_at desc,i.id desc),'[]'::jsonb)
   from public.waiting_items i where i.company_id=c.id and i.person_id=auth.uid() and i.resolved_at is not null
    and i.agent_rule_id is null and i.channel_message_id is null and i.note_id is null
    and i.kind not in ('question','hand','permission')),
  'questions_done',public.agent_questions_done(c.id))
 from public.companies c where c.slug=s;
$$;;
