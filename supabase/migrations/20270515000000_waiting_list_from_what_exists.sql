-- #1093 (spec #1089): "Waiting on you" lists only what a screen can open, and the policies of the tables that stay name
-- no switched-off table. The list reads the waiting items addressed to the reader and the one wait that names an Agent
-- (its keys); the old board's approvals, the three request queues, the old Conversation record's stored cards, Channels
-- and the rule record leave it, and the items they left are not listed. The waiting items' and the Company log's read
-- rules drop the old board's Card rule and the Channel, note and rule conditions; the Company log keeps its rule of who
-- reads what and the private rows it has.
--
-- Nothing is dropped but the old board's two restrictive policies on the two tables that stay (waiting_items and
-- company_log), which no row of an existing feature is read through. Every table and column stays; the rows the removed
-- features left stay where they are, and the previous release runs against this schema unchanged (ADR 0023): it filters
-- the kinds it does not draw already, and it reads the same rows of its own.

-- The list: the reader's own waiting items, until they act where it came from, and the Agents waiting for the keys a
-- Company's held Provider key has not given their profiles yet. An item a removed feature left (a rule suggestion, a
-- Channel mention, a note mention, a stored question, hand or permission) waits on nobody.
create or replace function public.waiting_list(c uuid)
returns table(kind text, id bigint, title text, body text, asked_by text, card_id bigint, conversation_id uuid, created_at timestamptz)
language plpgsql stable set search_path='' set plan_cache_mode=force_generic_plan as $$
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
 ) x(kind,id,title,body,asked_by,card_id,conversation_id,created_at)
 order by created_at desc, id desc;
end $$;

-- A waiting item is its person's own, of their Company, and follows the Agent of the Conversation it names. The rule
-- record's, Channel's and note's conditions leave with their features; no stored card is drawn any more.
alter policy waiting_items_read on public.waiting_items using (
 person_id=auth.uid() and public.is_member(company_id) and public.can_see_conversation_agent(company_id, conversation_id));

-- The old board's Card rule restricted the waiting items and the log rows of Cards. Its Cards are switched off, and the
-- facts the rule read are kept on the rows themselves now.
drop policy if exists card_agent_visible on public.waiting_items;
drop policy if exists card_agent_visible_write on public.waiting_items;
drop policy if exists card_agent_visible on public.company_log;
drop policy if exists card_agent_visible_write on public.company_log;

-- The old board's Card rule and the Channel rule restricted the log's rows by tables that are off. Their fact is kept on
-- the row itself now: a Card row names the Agent the Card was made with in `card_agent_id`, and a Channel row names its
-- Channel in `details.channel_id`. The rows already written are filled here from the tables that stay, and the functions
-- that write them keep filling them while the old tables stay.
alter table public.company_log add column card_agent_id uuid;
comment on column public.company_log.card_agent_id is 'The Agent of the old-board Card this row names, or of its Conversation, so the log hides it from a Member that Agent is hidden from (#1093).';

update public.company_log l
set card_agent_id = coalesce(w.agent_id, v.agent_id)
from public.work_cards w
left join public.conversations v on v.id = w.conversation_id and v.company_id = w.company_id
where l.card_id = w.id and l.company_id = w.company_id and l.card_agent_id is null and coalesce(w.agent_id, v.agent_id) is not null;

update public.company_log l set details = l.details || jsonb_build_object('channel_id', w.channel_id)
from public.work_cards w
where l.card_id = w.id and l.company_id = w.company_id and w.channel_id is not null and l.details->>'channel_id' is null
  and l.source in ('channel_cards','channel_replies','channel_handover_replies','agent_handovers','reply_cards','reply_card_answers');
update public.company_log l set details = l.details || jsonb_build_object('channel_id', m.channel_id)
from public.channel_messages m
where l.source = 'channel_replies' and l.source_id = m.id and l.details->>'channel_id' is null;
update public.company_log l set details = l.details || jsonb_build_object('channel_id', m.channel_id)
from public.reply_cards rc join public.channel_messages m on m.id = rc.channel_message_id
where l.source in ('reply_cards','reply_card_answers') and l.source_id = rc.id and rc.channel_message_id is not null and l.details->>'channel_id' is null;
update public.company_log l set details = l.details || jsonb_build_object('channel_id', m.channel_id)
from public.channel_permissions p join public.channel_messages m on m.id = p.message_id
where l.source = 'channel_permissions' and l.source_id = p.id and l.details->>'channel_id' is null;
update public.company_log l set details = l.details || jsonb_build_object('channel_id', m.channel_id)
from public.agent_handovers h join public.channel_messages m on m.id = h.channel_message_id
where l.source in ('agent_handovers','channel_handover_replies') and l.source_id = h.id and h.channel_message_id is not null and l.details->>'channel_id' is null;

create or replace function public.log_card_activity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,card_agent_id,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),(select name from public.people where id=new.actor_id),
   'card',new.card_id,(select coalesce(w.agent_id,v.agent_id) from public.work_cards w left join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id
    where w.company_id=new.company_id and w.id=new.card_id),new.action,new.details,'work_activity',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;

create or replace function public.log_card_comment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,card_agent_id,action,body,source,source_id,created_at)
  values(new.company_id,new.author_id,public.log_actor_kind(new.company_id,new.author_id),(select name from public.people where id=new.author_id),
   'card',new.card_id,(select coalesce(w.agent_id,v.agent_id) from public.work_cards w left join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id
    where w.company_id=new.company_id and w.id=new.card_id),'note',new.body,'work_comments',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;

-- A Channel's row knows its Channel from its own details; the writers that stay say so, and those that leave say it too
-- while their tables stay.
create or replace function public.channel_reply_card() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
  select new.company_id,new.agent_id,'agent',new.author_name,'card',w.id,new.agent_id,'channel_reply',
   jsonb_build_object('channel_id',new.channel_id),'channel_replies',new.id,new.created_at
  from public.work_cards w where w.company_id=new.company_id and w.channel_id=new.channel_id
  on conflict (source,source_id) do nothing;
 return null;
end $$;

create or replace function public.channel_show_card(message bigint, run text, call text, kind text, title text, content jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r public.channel_runs; m public.channel_messages; kept public.reply_cards; opened text:=case when kind='hand' then 'open' else 'shown' end;
begin
 select * into kept from public.reply_cards c where c.channel_message_id=message and c.run_id=run and c.call_id=call;
 if found then return jsonb_build_object('state','shown','card',kept.id); end if;
 select * into r from public.channel_runs where message_id=message and run_id=run;
 select * into m from public.channel_messages where id=message;
 if r.message_id is null or m.id is null or m.author<>'person' or r.run_id is distinct from run
  or kind not in ('draft','review','hand')
  or not public.channel_can_show_cards(r.channel_id,m.person_id,r.agent_id)
  or opened='open' and exists(select 1 from public.stopped_runs s where s.channel_message_id=message and s.run_id=run) then return jsonb_build_object('state','refused'); end if;
 if not (public.reply_card_text(to_jsonb(title),100) and public.reply_card_valid(kind,opened,content)) then
  return jsonb_build_object('state','invalid'); end if;
 insert into public.reply_cards(company_id,channel_message_id,channel_ordinal,run_id,call_id,kind,title,content,state)
  values(r.company_id,message,r.ordinal,run,call,kind,title,content,opened)
  on conflict (channel_message_id,run_id,call_id) do nothing returning * into kept;
 if kept.id is null then
  select * into kept from public.reply_cards c where c.channel_message_id=message and c.run_id=run and c.call_id=call;
 elsif kept.kind<>'hand' then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
   values(r.company_id,r.agent_id,'agent',(select name from public.hermes_agents where id=r.agent_id),'agent',r.agent_id,'agent_card_shown',
    jsonb_build_object('card',jsonb_build_object('kind',kept.kind,'title',kept.title)||case when kept.kind='review' then
      (select jsonb_build_object('fine',count(*) filter (where i->'fine'='true'::jsonb),'edits',count(*) filter (where i->'fine'='false'::jsonb))
       from jsonb_array_elements(kept.content->'items') i) else '{}'::jsonb end,
     'private',true,'teller',m.person_id,'channel_id',r.channel_id),
    'reply_cards',kept.id,kept.created_at)
   on conflict (source,source_id) do nothing;
 end if;
 return jsonb_build_object('state','shown','card',kept.id);
end $$;

create or replace function public.channel_hand_to_agent(message bigint, run text, call text, agent_name text, goal text, context text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m public.channel_messages; r public.channel_runs; target public.hermes_agents; handed public.agent_handovers; card bigint; asker text;
begin
 select * into m from public.channel_messages where id=message for no key update;
 select * into r from public.channel_runs where message_id=message and run_id=run;
 if m.id is null or m.author<>'person' or r.message_id is null or r.agent_id is null
  or not public.channel_can_hand_over(m.channel_id,m.person_id,r.agent_id)
  then return jsonb_build_object('state','refused'); end if;
 if exists(select 1 from public.stopped_runs s where s.channel_message_id=message and s.run_id=run)
  then return jsonb_build_object('state','refused'); end if;
 if coalesce(agent_name,'')='' or coalesce(goal,'')='' then return jsonb_build_object('state','ignored'); end if;
 select * into target from public.hermes_agents a
  where a.company_id=r.company_id and a.id<>r.agent_id and a.profile is not null
   and lower(btrim(a.name))=lower(btrim(agent_name))
  order by a.id limit 1;
 if not found then return jsonb_build_object('state','ignored'); end if;
 insert into public.agent_handovers(company_id,channel_message_id,run_id,call_id,from_agent,to_agent,goal,context)
  values(r.company_id,message,run,call,r.agent_id,target.id,btrim(goal),nullif(btrim(coalesce(context,'')),''))
  on conflict (channel_message_id,run_id,call_id) do nothing returning * into handed;
 if handed.id is not null then
  select name into asker from public.hermes_agents where id=r.agent_id;
  select w.id into card from public.work_cards w where w.company_id=r.company_id and w.channel_id=m.channel_id;
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
   values(r.company_id,r.agent_id,'agent',asker,case when card is null then 'agent' else 'card' end,card,target.id,'agent_handed_to',
    jsonb_build_object('agent_name',asker,'to_name',target.name,'goal',handed.goal,'channel_id',m.channel_id),'agent_handovers',handed.id,handed.created_at)
   on conflict (source,source_id) do nothing;
 end if;
 return jsonb_build_object('state','created','agent',target.name);
end $$;

create or replace function public.close_handover_answer(h bigint, run text, run_outcome text, answer text) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.agent_handovers;
begin
 if run_outcome is null or run_outcome not in ('completed','failed','no_model','no_credit','key_refused','model_missing','no_access','stopped','lost') or (run_outcome='completed') <> (coalesce(btrim(answer),'') <> '')
  then raise exception 'handoverFailed' using errcode='22023'; end if;
 update public.agent_handovers set state='returning', target_outcome=run_outcome,
  summary=case when run_outcome='completed' then left(btrim(answer),8000) end, target_closed_at=now(), attempted_at=null,
  return_started_at=now()
  where id=h and state='answering' and answer_run=run and target_outcome is null
  returning * into r;
 if r.id is not null and run_outcome='completed' and r.channel_message_id is not null then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
   select r.company_id,r.to_agent,'agent',t.name,'card',w.id,r.to_agent,'channel_reply',
    jsonb_build_object('channel_id',(select m.channel_id from public.channel_messages m where m.id=r.channel_message_id)),
    'channel_handover_replies',r.id,now()
   from public.hermes_agents t
   join public.work_cards w on w.company_id=r.company_id
    and w.channel_id=(select m.channel_id from public.channel_messages m where m.id=r.channel_message_id)
   where t.id=r.to_agent
   on conflict (source,source_id) do nothing;
 end if;
 return r.id is not null;
end $$;

create or replace function public.close_handover_target(h bigint, run text, run_outcome text, words text) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.agent_handovers; target public.hermes_agents;
begin
 if run_outcome='completed' and exists(select 1 from public.agent_handovers c where c.parent_id=h and c.run_id=run) then
  update public.agent_handovers set state='handing', attempted_at=null, answer_started_at=null
   where id=h and state='target' and target_run=run and target_outcome is null and not answers_person
   returning * into r;
  return r.id is not null;
 end if;
 if run_outcome is null or run_outcome not in ('completed','failed','no_model','no_credit','key_refused','model_missing','no_access','stopped','lost') or (run_outcome='completed') <> (coalesce(btrim(words),'') <> '')
  then raise exception 'handoverFailed' using errcode='22023'; end if;
 update public.agent_handovers set state=case when answers_person then 'done' else 'returning' end, target_outcome=run_outcome,
  summary=case when run_outcome='completed' then left(btrim(words),8000) end, target_closed_at=now(), attempted_at=null,
  return_started_at=case when answers_person then null else now() end,
  closed_at=case when answers_person then now() end
  where id=h and state='target' and target_run=run and target_outcome is null
  returning * into r;
 if r.id is not null and r.answers_person and r.conversation_id is not null then
  insert into public.conversation_run_ends(company_id,conversation_id,run_id,outcome)
   values(r.company_id,r.conversation_id,r.run_id,run_outcome) on conflict do nothing;
  if run_outcome='completed' then
   select * into target from public.hermes_agents where id=r.to_agent;
   insert into public.conversation_messages(company_id,conversation_id,author,agent_id,author_name,body,run_id)
    values(r.company_id,r.conversation_id,'agent',target.id,coalesce(target.name,''),left(words,200000),run) on conflict do nothing;
  end if;
 end if;
 if r.id is not null and run_outcome='completed' and r.channel_message_id is not null then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
   select r.company_id,r.to_agent,'agent',t.name,'card',w.id,r.to_agent,'channel_reply',
    jsonb_build_object('channel_id',(select m.channel_id from public.channel_messages m where m.id=r.channel_message_id)),
    'channel_handover_replies',r.id,now()
   from public.hermes_agents t
   join public.work_cards w on w.company_id=r.company_id
    and w.channel_id=(select m.channel_id from public.channel_messages m where m.id=r.channel_message_id)
   where t.id=r.to_agent
   on conflict (source,source_id) do nothing;
 end if;
 return r.id is not null;
end $$;

create or replace function public.settle_channel_question(card bigint, verdict text) returns text
language plpgsql security definer set search_path='' as $$
declare asked public.reply_cards; called public.channel_runs;
begin
 if verdict is null or verdict not in ('answered','closed') then raise exception 'questionVerdictInvalid' using errcode='22023'; end if;
 select * into asked from public.reply_cards where id=card and kind='question' and channel_message_id is not null for update;
 if not found then return null; end if;
 if not (asked.state='sending' or verdict='answered' and asked.state='closed' and asked.content ? 'answer') then return asked.state; end if;
 update public.reply_cards set state=verdict where id=asked.id;
 if verdict='answered' then
  select * into called from public.channel_runs
   where message_id=asked.channel_message_id and ordinal=coalesce(asked.channel_ordinal,1);
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
   values(asked.company_id,asked.answered_by,'person',(select name from public.people where id=asked.answered_by),'agent',called.agent_id,
    'agent_question_answered',
    jsonb_build_object('question',jsonb_build_object('text',asked.content->'question','answer',asked.content->'answer'),
     'private',true,'teller',asked.answered_by,
     'channel_id',(select m.channel_id from public.channel_messages m where m.id=asked.channel_message_id)),
    'reply_card_answers',asked.id,asked.answered_at)
   on conflict (source,source_id) do nothing;
 end if;
 return verdict;
end $$;

create or replace function public.settle_channel_permission(card bigint, verdict text) returns text
language plpgsql security definer set search_path='' as $$
declare asked public.channel_permissions;
begin
 if verdict is null or verdict not in ('decided','closed') then raise exception 'permissionVerdictInvalid' using errcode='22023'; end if;
 select * into asked from public.channel_permissions where id=card for update;
 if not found then return null; end if;
 if not (asked.state='sending' or verdict='decided' and asked.state='closed' and asked.content ? 'choice') then return asked.state; end if;
 update public.channel_permissions set state=verdict where id=asked.id;
 if verdict='decided' then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
   values(asked.company_id,asked.decided_by,'person',(select name from public.people where id=asked.decided_by),'agent',
    (select r.agent_id from public.channel_runs r where r.run_id=asked.run_id),'agent_permission_decided',
    jsonb_build_object('permission',jsonb_build_object('text',case when btrim(asked.content->>'description',E' \t\r\n')<>'' then asked.content->'description' else asked.content->'command' end,
     'choice',asked.content->'choice'),'private',true,'teller',asked.decided_by,
     'channel_id',(select m.channel_id from public.channel_messages m where m.id=asked.message_id)),
    'channel_permissions',asked.id,asked.decided_at)
   on conflict (source,source_id) do nothing;
 end if;
 return verdict;
end $$;

-- A Channel's log row was read by its channel's Members alone. Channels are switched off, and no table that stays holds
-- who was in one, so a Channel's row is kept for the person it is about and for the Company's Owner alone. The rule below
-- names the Channel in the row's own details, never a Channel table.
drop policy if exists channel_archive_rows on public.company_log;

-- The Company's log keeps one rule: a Member reads its rows, an Agent hidden from them is left out, and a private row is
-- its actor's, its teller's, or one an Owner or a Manager may read. A Card row follows the Agent the Card was made with,
-- and a Channel's row is kept for its actor, its teller and the Owner.
alter policy company_log_read on public.company_log using (
 public.is_member(company_id) and public.can_see_agent(company_id, agent_id) and public.can_see_agent(company_id, actor_id)
 and (card_agent_id is null or public.can_see_agent(company_id, card_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
 and (details->>'channel_id' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text or public.is_company_owner(company_id))
 and (details->>'private' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text
  or case when details->>'private'='owners' then public.is_company_owner(company_id) else public.can_manage_company(company_id) end));

-- A Chat's log row was put on the Card tied to its Conversation, where the old board's Card rule decided who read it. The
-- old board is switched off, so the row is on the Conversation's Agent and private to the person whose Chat it is, as a
-- Chat's other rows already are.
create or replace function public.log_chat_event(conversation uuid, actor uuid, actor_kind text, actor_name text, action text,
 details jsonb, teller uuid, origin text, origin_id bigint, at timestamp with time zone) returns void
language plpgsql set search_path='' as $$
declare talk public.conversations;
begin
 select * into talk from public.conversations where id=conversation;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
  values(talk.company_id,actor,actor_kind,actor_name,'agent',null,talk.agent_id,action,
   details||jsonb_build_object('private',true,'teller',teller),origin,origin_id,at)
  on conflict (source,source_id) do nothing;
end $$;

-- A note's log row followed its note's text. The old board's notes are switched off, so nothing writes such a row any
-- more; the one exception stays for the rows an install already holds, marked by the trigger that writes it, without
-- reading the switched-off note.
create or replace function public.log_note_edit() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform set_config('gtmworks.note_log_edit',new.id::text,true);
 update public.company_log set body=new.body, details=details || jsonb_build_object('edited_at',new.edited_at)
  where source='work_comments' and source_id=new.id;
 perform set_config('gtmworks.note_log_edit','',true);
 return null;
end $$;

create or replace function public.refuse_log_change() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and old.source='work_comments' and current_setting('gtmworks.note_log_edit',true)=old.source_id::text
  and to_jsonb(new) - 'body' - 'details' = to_jsonb(old) - 'body' - 'details'
  and new.details - 'edited_at' = old.details - 'edited_at' and new.details->>'edited_at' is not null then
  return new;
 end if;
 raise exception 'logIsPermanent' using errcode='42501';
end $$;
