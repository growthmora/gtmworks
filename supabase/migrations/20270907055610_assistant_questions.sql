-- #5561 (ADR 0107): a question an Outside assistant leaves for the person who signed it in. It stands in the one list of what waits on
-- them, beside the Agents' (ADR 0103), so it is kept in the same table: `client_id` and `assistant` say which assistant asked, where an
-- Agent's names its Agent. It came from no chat, so its answer is kept here and the assistant reads it when it next asks. Additive: the
-- release before writes none of these and reads an Agent's as it did.
alter table public.agent_questions
 alter column agent_id drop not null,
 add column client_id uuid,
 add column assistant text constraint agent_questions_assistant_check check (char_length(btrim(assistant)) between 1 and 100),
 add column revoked boolean not null default false,
 add constraint agent_questions_asker_check check ((agent_id is null) = (client_id is not null) and (client_id is null) = (assistant is null) and (client_id is null or conversation_id is null)),
 drop constraint agent_questions_state_check,
 add constraint agent_questions_state_check check (state in ('open','answered','withdrawn','closed')),
 -- Every other question that closes does so as it is read, by its day alone.
 add constraint agent_questions_revoked_check check (revoked = (state = 'closed') and (not revoked or client_id is not null));
comment on table public.agent_questions is 'What an Agent (#5559, ADR 0103) or a person''s own Outside assistant (#5561, ADR 0107) asked one person and left in their Inbox: the question as it was given, the chat an Agent''s came from (none for a Team chat), the day it closes with nothing done, and how it ended. `version` counts its wordings, so an answer is for the words that were read; `sending` is the one answer on its way to an Agent''s chat; `revoked` is an assistant''s that closed because its person or an Administrator ended the assistant.';
create index agent_questions_assistant on public.agent_questions(person_id, client_id) where client_id is not null;

-- As they were (#5559), and an assistant's question too, which has no Agent to be hidden and no chat to open.
create or replace function public.agent_question_is_theirs(q public.agent_questions, person uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select q.person_id = person
  and exists(select 1 from public.members m where m.company_id = q.company_id and m.person_id = person and m.removed_at is null)
  and (q.agent_id is null or public.agent_visible_to(q.company_id, person, q.agent_id))
  and (q.conversation_id is null or public.conversation_can_act(q.company_id, q.conversation_id, person));
$$;
-- One of an assistant that was revoked is closed by that alone, whichever way it was ended.
create or replace function public.agent_question_now(q public.agent_questions) returns public.agent_questions language plpgsql stable security definer set search_path = '' as $$
declare ended timestamptz;
begin
 if q.state = 'open' and q.client_id is not null and not exists(select 1 from auth.oauth_consents s where s.user_id = q.person_id and s.client_id = q.client_id and s.revoked_at is null) then
  select max(s.revoked_at) into ended from auth.oauth_consents s where s.user_id = q.person_id and s.client_id = q.client_id;
  -- A day that passed before the assistant was revoked had closed it already.
  if q.closes_at <= coalesce(ended, now()) then ended := q.closes_at; else q.revoked := true; end if;
  q.state := 'closed'; q.ended_at := coalesce(ended, now());
 elsif q.state = 'open' and q.sending_since <= now() - interval '5 minutes' and exists(select 1 from public.conversation_writers w where w.conversation_id = q.conversation_id and w.send_key = q.sending) then
  q.state := 'answered'; q.answer := q.sending_answer; q.answered_in := 'inbox'; q.ended_at := q.sending_since; q.sending := null; q.sending_answer := null; q.sending_since := null;
 elsif q.state = 'open' and q.sending is null and q.closes_at <= now() then q.state := 'closed'; q.ended_at := q.closes_at; end if;
 return q;
end $$;
create or replace function public.agent_question_card(asked public.agent_questions) returns jsonb language sql stable security definer set search_path = '' as $$
 select jsonb_strip_nulls(jsonb_build_object('id',q.id,'version',q.version,'agent',(select jsonb_build_object('id',a.id,'name',a.name) from public.hermes_agents a where a.id = q.agent_id),
  'assistant',q.assistant,'revoked',case when q.revoked then true end,'conversation',q.conversation_id,'question',q.question,'facts',to_jsonb(q.facts),'answers',to_jsonb(q.answers),'pick',q.pick,'reason',q.reason,'closes_on',q.closes_on,'closes_at',q.closes_at,
  'changed',q.changed,'asked_at',q.asked_at,'state',q.state,'answer',q.answer,'answered_in',q.answered_in,'why',q.why,'ended_at',q.ended_at,
  -- An answer that may be in the chat: the server that sent it stopped before it could say.
  'held',case when q.sending_since <= now() - interval '5 minutes' then q.sending_answer end))
 from public.agent_question_now(asked) q;
$$;
create or replace function public.agent_questions_waiting(c uuid) returns table(id bigint, question text, asked_by text, conversation_id uuid, asked_at timestamptz, card jsonb)
language sql stable security definer set search_path = '' as $$
 select q.id, q.question, coalesce(a.name, q.assistant), q.conversation_id, q.asked_at, public.agent_question_card(q)
  from public.agent_questions q left join public.hermes_agents a on a.company_id = q.company_id and a.id = q.agent_id
  where q.company_id = c and q.person_id = auth.uid() and public.agent_question_stands(q) = 'open'
   and (q.snoozed_until is null or q.snoozed_until <= now()) and public.agent_question_is_theirs(q, auth.uid())
  order by q.asked_at desc, q.id desc;
$$;
create or replace function public.agent_questions_in_chat(c uuid, ids bigint[]) returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(case when q.person_id = auth.uid() then public.agent_question_card(q)
   -- What its person said in another chat, and why the Agent took it back there, is not this chat's to read.
   else public.agent_question_card(q) - '{why,held,changed}'::text[] - case when q.answered_in = 'chat' then 'answer' else '' end end
   || jsonb_build_object('mine',q.person_id = auth.uid(),'person',p.name) order by q.id),'[]'::jsonb)
  from public.agent_questions q join public.people p on p.id = q.person_id
  where q.company_id = c and q.id = any(ids) and q.agent_id is not null and public.is_member(c) and public.can_see_agent(c, q.agent_id)
   and (q.conversation_id is null or public.conversation_can_act(c, q.conversation_id, auth.uid()));
$$;
create or replace function public.answer_agent_question(asked bigint, read integer, said text, send uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare q public.agent_questions; key uuid := send;
begin
 -- An Outside assistant acts as the person everywhere but here: a question that waits on them is answered by nobody else (ADR 0107).
 if coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'client_id','') <> '' then raise exception 'questionNotAnAssistants' using errcode = '42501'; end if;
 if btrim(coalesce(said,'')) = '' or read is null or send is null then raise exception 'questionInvalid' using errcode = '22023'; end if;
 select a.* into q from public.agent_questions a where a.id = asked for update;
 if q.id is null or not public.agent_question_is_theirs(q, auth.uid()) then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
 if q.agent_id is not null and not public.conversation_can_write(q.company_id, auth.uid()) then raise exception 'questionReadOnly' using errcode = '42501'; end if;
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
 -- An Outside assistant's has no chat to be sent to: the answer is kept, and the assistant reads it when it next asks.
 if q.client_id is not null then
  update public.agent_questions a set state = 'answered', answer = btrim(said), answered_in = 'inbox', ended_at = now() where a.id = q.id returning a.* into q;
  return jsonb_build_object('state','kept','question',public.agent_question_card(q));
 end if;
 update public.agent_questions a set sending = key, sending_answer = said, sending_since = now() where a.id = q.id;
 return jsonb_build_object('state','send','key',key,'company',q.company_id,'question',public.agent_question_card(q));
end $$;
-- As it was (#5559); an assistant puts none out of its person's sight either.
create or replace function public.put_off_agent_question(asked bigint, until timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare q public.agent_questions;
begin
 if coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'client_id','') <> '' then raise exception 'questionNotAnAssistants' using errcode = '42501'; end if;
 select a.* into q from public.agent_questions a where a.id = asked for update;
 if q.id is null or not public.agent_question_is_theirs(q, auth.uid()) then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
 if public.agent_question_stands(q) <> 'open' then return false; end if;
 if until is null or until <= now() or until > now() + interval '2 days' then raise exception 'questionInvalid' using errcode = '22023'; end if;
 if until >= q.closes_at then raise exception 'questionClosesFirst' using errcode = '22023'; end if;
 update public.agent_questions a set snoozed_until = until where a.id = q.id;
 return true;
end $$;
-- As it was, but that no Agent is told of what a person's own assistant asked them.
create or replace function public.agent_question_for_agent(who jsonb, call text, args jsonb) returns jsonb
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
    where q.company_id = c and q.person_id = person and q.agent_id is not null and (q.agent_id = me.id or me.is_default) and public.agent_question_is_theirs(q, person) and public.agent_question_stands(q) = 'open'),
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

-- An assistant that was ended asks nothing more, and one signed in again under the same client starts with none that wait. What closes
-- here already reads as closed (agent_question_now); this keeps it so after a new sign-in.
create function public.close_assistant_questions(person uuid, client uuid) returns void language sql security definer set search_path = '' as $$
 update public.agent_questions q set state = 'closed', revoked = true, ended_at = (public.agent_question_now(q)).ended_at
  where q.person_id = person and q.client_id = client and q.state = 'open' and (public.agent_question_now(q)).revoked;
$$;
revoke all on function public.close_assistant_questions(uuid,uuid) from public, anon, authenticated, service_role;
-- The person's own Revoke, after Auth ended the grant: gtmworks's last-use row goes, and the assistant's questions close.
create function public.forget_outside_assistant(client uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
 if auth.uid() is null or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'client_id','') <> '' then raise exception 'outsideAssistantNotAllowed' using errcode = '42501'; end if;
 delete from public.outside_assistant_uses u where u.person_id = auth.uid() and u.client_id = client;
 perform public.close_assistant_questions(auth.uid(), client);
end $$;
revoke all on function public.forget_outside_assistant(uuid) from public, anon, service_role;
grant execute on function public.forget_outside_assistant(uuid) to authenticated;
-- As it was (#2140), and the assistant's questions close with it.
create or replace function public.revoke_company_outside_assistant(c uuid, person uuid, client uuid, granted timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare ended uuid;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'outsideAssistantNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null) then return; end if;
 update auth.oauth_consents set revoked_at=now()
  where user_id=person and client_id=client and granted_at=granted and revoked_at is null
  returning id into ended;
 if ended is null then return; end if;
 delete from auth.sessions where user_id=person and oauth_client_id=client;
 delete from auth.oauth_authorizations
  where user_id=person and client_id=client and status='approved' and authorization_code is not null;
 delete from public.outside_assistant_uses where person_id=person and client_id=client;
 perform public.close_assistant_questions(person,client);
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,person_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member',person,'assistant_ended',
   jsonb_build_object('person_name',(select name from public.people where id=person),'assistant',(select left(client_name,120) from auth.oauth_clients where id=client),'private','owners','teller',person),
   'company_links',nextval('public.company_link_log_seq'),now());
end $$;

-- What an Outside assistant does with its questions, each call as the person whose token it holds and for the client that token was
-- issued to: it leaves one for that person, changes and withdraws its own, and lists its own with their answers. Another assistant of the
-- same person's finds none of them. There is no call that answers one. Each act writes one Activity log row, never the question's words.
create function public.outside_assistant_question(c uuid, call text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
 me uuid := auth.uid(); client uuid := nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'client_id','')::uuid; named text := public.outside_assistant_name(); q public.agent_questions; act text;
 given_facts text[] := array(select jsonb_array_elements_text(coalesce(args -> 'facts','[]'::jsonb))); given_answers text[] := array(select jsonb_array_elements_text(coalesce(args -> 'answers','[]'::jsonb)));
 day date := (args ->> 'closes_on')::date; day_ends timestamptz := (args ->> 'closes_at')::timestamptz; kept text;
begin
 if named is null then raise exception 'outsideAssistantRequired' using errcode = '42501'; end if;
 if not coalesce(public.is_member(c),false) then raise exception 'questionNotMember' using errcode = '42501'; end if;
 if call = 'list' then
  -- Those that wait first, then the newest that ended.
  return (select coalesce(jsonb_agg(l.card order by l.waits desc, l.id desc),'[]'::jsonb) from (
   select a.id, public.agent_question_stands(a) = 'open' as waits, public.agent_question_card(a) as card from public.agent_questions a
    where a.company_id = c and a.person_id = me and a.client_id = client order by 2 desc, a.id desc limit 200) l);
 end if;
 if day_ends <= now() then raise exception 'questionDayPassed' using errcode = '22023'; end if;
 if call = 'leave' then
  if coalesce(args ->> 'key','') = '' then raise exception 'questionInvalid' using errcode = '22023'; end if;
  -- The assistant's own word for it, so the same one given by another person or assistant is another key.
  kept := 'assistant:' || me || ':' || client || ':' || encode(sha256(convert_to(args ->> 'key','UTF8')),'hex');
  insert into public.agent_questions(company_id,person_id,client_id,assistant,key,question,facts,answers,pick,reason,closes_on,closes_at)
   values (c,me,client,named,kept,args ->> 'question',given_facts,given_answers,args ->> 'pick',args ->> 'reason',day,day_ends)
   on conflict (company_id,key) do nothing returning * into q;
  if q.id is null then select a.* into q from public.agent_questions a where a.company_id = c and a.key = kept; return public.agent_question_card(q) || '{"again":true}'::jsonb; end if;
  act := 'left';
 else
  select a.* into q from public.agent_questions a where a.id = (args ->> 'id')::bigint and a.company_id = c and a.person_id = me and a.client_id = client for update;
  if q.id is null then raise exception 'questionNotFound' using errcode = 'P0002'; end if;
  if public.agent_question_stands(q) <> 'open' then return public.agent_question_card(q) || '{"over":true}'::jsonb; end if;
  case call
  when 'change' then
   -- The same words are no change: the call was sent twice.
   if (q.question,q.facts,q.answers,q.pick,q.reason,q.closes_on,q.closes_at) is not distinct from (args ->> 'question',given_facts,given_answers,args ->> 'pick',args ->> 'reason',day,day_ends) then return public.agent_question_card(q); end if;
   update public.agent_questions a set question = args ->> 'question', facts = given_facts, answers = given_answers, pick = args ->> 'pick', reason = args ->> 'reason',
     closes_on = day, closes_at = day_ends, version = a.version + 1, changed = args ->> 'changed', worded_at = now() where a.id = q.id returning a.* into q;
   act := 'changed';
  when 'withdraw' then
   update public.agent_questions a set state = 'withdrawn', why = args ->> 'why', ended_at = now() where a.id = q.id returning a.* into q;
   act := 'withdrawn';
  else raise exception 'questionInvalid' using errcode = '22023';
  end case;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at,via)
  values (c,me,public.log_actor_kind(c,me),(select p.name from public.people p where p.id = me),'company','assistant_question_' || act,
   jsonb_build_object('private',true,'teller',me,'question',q.id),'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
 return public.agent_question_card(q);
end $$;
revoke all on function public.outside_assistant_question(uuid,text,jsonb) from public, anon, service_role;
grant execute on function public.outside_assistant_question(uuid,text,jsonb) to authenticated;
