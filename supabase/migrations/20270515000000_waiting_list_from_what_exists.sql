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

-- A waiting item is its person's own, of their Company, and follows the Agent of the Conversation it names. A Card item
-- also keeps the Card's Agent and its Conversation's Agent on the row, so the rule below hides it from a Member those
-- Agents are hidden from without reading the switched-off Card.
alter table public.waiting_items add column card_agent_id uuid;
alter table public.waiting_items add column card_conversation_agent_id uuid;

update public.waiting_items i
set card_agent_id = w.agent_id,
 card_conversation_agent_id = v.agent_id
from public.work_cards w
left join public.conversations v on v.id = w.conversation_id and v.company_id = w.company_id
where i.card_id = w.id and i.company_id = w.company_id and (i.card_agent_id is null or i.card_conversation_agent_id is null);

create or replace function public.add_waiting_item(c uuid, person uuid, item_kind text, item_title text, item_body text default ''::text, card bigint default null::bigint, conversation uuid default null::uuid, asker text default ''::text) returns bigint
language plpgsql security definer set search_path='' as $$
declare result bigint; card_archived timestamptz;
begin
 if not exists(select 1 from public.members where company_id=c and person_id=person and removed_at is null) then raise exception 'not a member' using errcode='22023'; end if;
 if conversation is not null and not exists(select 1 from public.conversations where id=conversation and company_id=c and person_id=person) then raise exception 'conversation not found' using errcode='P0002'; end if;
 if card is not null then
  select w.archived_at into card_archived from public.work_cards w where w.company_id=c and w.id=card for key share;
  if card_archived is not null then return null; end if;
 end if;
 insert into public.waiting_items(company_id,person_id,kind,title,body,asked_by,card_id,conversation_id,card_agent_id,card_conversation_agent_id)
  values(c,person,item_kind,btrim(item_title),coalesce(item_body,''),coalesce(asker,''),card,conversation,
   (select w.agent_id from public.work_cards w where w.company_id=c and w.id=card),
   (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=c and w.id=card))
  returning id into result;
 return result;
end $$;

alter policy waiting_items_read on public.waiting_items using (
 person_id=auth.uid() and public.is_member(company_id) and public.can_see_conversation_agent(company_id, conversation_id)
 and (card_agent_id is null or public.can_see_agent(company_id, card_agent_id))
 and (card_conversation_agent_id is null or public.can_see_agent(company_id, card_conversation_agent_id)));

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
alter table public.company_log add column card_conversation_agent_id uuid;
comment on column public.company_log.card_agent_id is 'The Agent the old-board Card this row names was made with, so the log hides it from a Member that Agent is hidden from (#1093).';
comment on column public.company_log.card_conversation_agent_id is 'The Agent of the Conversation the old-board Card this row names is tied to, so the log hides it from a Member that Agent is hidden from (#1093).';

-- The backfills rewrite rows the log keeps whole; its append-only guard is suspended for them and put back before this
-- migration ends, so an install that already holds log rows updates as an empty one does.
alter table public.company_log disable trigger company_log_append_only;

update public.company_log l
set card_agent_id = coalesce(l.card_agent_id, w.agent_id),
 card_conversation_agent_id = coalesce(l.card_conversation_agent_id, v.agent_id)
from public.work_cards w
left join public.conversations v on v.id = w.conversation_id and v.company_id = w.company_id
where l.card_id = w.id and l.company_id = w.company_id and (l.card_agent_id is null or l.card_conversation_agent_id is null);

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

alter table public.company_log enable trigger company_log_append_only;

create or replace function public.log_card_activity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
  values(new.company_id,new.actor_id,public.log_actor_kind(new.company_id,new.actor_id),(select name from public.people where id=new.actor_id),
   'card',new.card_id,(select w.agent_id from public.work_cards w where w.company_id=new.company_id and w.id=new.card_id),
   (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=new.company_id and w.id=new.card_id),
   new.action,new.details,'work_activity',new.id,new.created_at)
  on conflict (source,source_id) do nothing;
 return null;
end;
$$;

create or replace function public.log_card_comment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,card_agent_id,card_conversation_agent_id,action,body,source,source_id,created_at)
  values(new.company_id,new.author_id,public.log_actor_kind(new.company_id,new.author_id),(select name from public.people where id=new.author_id),
   'card',new.card_id,(select w.agent_id from public.work_cards w where w.company_id=new.company_id and w.id=new.card_id),
   (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=new.company_id and w.id=new.card_id),
   'note',new.body,'work_comments',new.id,new.created_at)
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
 and (card_conversation_agent_id is null or public.can_see_agent(company_id, card_conversation_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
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

-- A note's log row followed its note's text through a trigger on the old board's notes. The old board is switched off,
-- and the log is permanent: the trigger goes, so no update of the log is ever allowed. The trigger's function stays with
-- its table until its removal spec names it.
drop trigger if exists work_comments_log_edit on public.work_comments;

create or replace function public.refuse_log_change() returns trigger
language plpgsql set search_path='' as $$
begin
 raise exception 'logIsPermanent' using errcode='42501';
end $$;

-- The writers that put a Card or a Channel on a log row say so in the row's own facts, for the rows they write from
-- now on; the definitions above are superseded by these where they overlap.

create or replace function public.channel_reply_card() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
  select new.company_id,new.agent_id,'agent',new.author_name,'card',w.id,new.agent_id,w.agent_id,
   (select v.agent_id from public.conversations v where v.id=w.conversation_id and v.company_id=w.company_id),'channel_reply',
   jsonb_build_object('channel_id',new.channel_id),'channel_replies',new.id,new.created_at
  from public.work_cards w where w.company_id=new.company_id and w.channel_id=new.channel_id
  on conflict (source,source_id) do nothing;
 return null;
end $$;

ALTER FUNCTION public.channel_reply_card() OWNER TO postgres;

create or replace function public.channel_hand_to_agent(message bigint, run text, call text, agent_name text, goal text, context text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
   values(r.company_id,r.agent_id,'agent',asker,case when card is null then 'agent' else 'card' end,card,target.id,
    (select w.agent_id from public.work_cards w where w.company_id=r.company_id and w.id=card),
    (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=r.company_id and w.id=card),
    'agent_handed_to',
    jsonb_build_object('agent_name',asker,'to_name',target.name,'goal',handed.goal,'channel_id',m.channel_id),'agent_handovers',handed.id,handed.created_at)
   on conflict (source,source_id) do nothing;
 end if;
 return jsonb_build_object('state','created','agent',target.name);
end $$;

ALTER FUNCTION public.channel_hand_to_agent(message bigint, run text, call text, agent_name text, goal text, context text) OWNER TO postgres;

create or replace function public.channel_run_card() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare k public.channels; stage bigint; made public.work_cards; line bigint;
begin
 select * into k from public.channels where id=new.channel_id and company_id=new.company_id;
 if k.id is null or k.kind<>'team' then return null; end if;
 select s.id into stage from public.work_stages s
  where s.company_id=k.company_id and s.board_column='progress' and s.kind='before_review'
  order by s.position,s.id limit 1;
 if stage is null then return null; end if;
 insert into public.work_cards(company_id,stage_id,title,agent_id,channel_id)
  values (k.company_id,stage,coalesce(k.name,''),new.agent_id,k.id)
  on conflict (channel_id) where channel_id is not null do nothing returning * into made;
 if made.id is null then return null; end if;
 insert into public.channel_notes(company_id,channel_id,kind,card_id,actor_name)
  values (k.company_id,k.id,'card',made.id,'') on conflict (card_id) where card_id is not null do nothing returning id into line;
 insert into public.company_log(company_id,actor_id,actor_kind,subject,card_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
  values (k.company_id,null,'system','card',made.id,made.agent_id,
   (select v.agent_id from public.conversations v where v.id=made.conversation_id and v.company_id=made.company_id),
   'channel_card_added',jsonb_build_object('channel_id',k.id,'channel',k.name),'channel_cards',made.id,now())
  on conflict (source,source_id) do nothing;
 return null;
end $$;

ALTER FUNCTION public.channel_run_card() OWNER TO postgres;

create or replace function public.close_handover_answer(h bigint, run text, run_outcome text, answer text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
   select r.company_id,r.to_agent,'agent',t.name,'card',w.id,r.to_agent,w.agent_id,
    (select v.agent_id from public.conversations v where v.id=w.conversation_id and v.company_id=w.company_id),'channel_reply',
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

ALTER FUNCTION public.close_handover_answer(h bigint, run text, run_outcome text, answer text) OWNER TO postgres;

create or replace function public.close_handover_target(h bigint, run text, run_outcome text, words text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
   select r.company_id,r.to_agent,'agent',t.name,'card',w.id,r.to_agent,w.agent_id,
    (select v.agent_id from public.conversations v where v.id=w.conversation_id and v.company_id=w.company_id),'channel_reply',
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

ALTER FUNCTION public.close_handover_target(h bigint, run text, run_outcome text, words text) OWNER TO postgres;

create or replace function public.close_note_run(message bigint, run text, run_outcome text, reply text, used_input bigint, used_output bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r public.note_runs;
begin
 if run_outcome is null or run_outcome not in ('completed','failed','no_model','no_credit','key_refused','model_missing','no_access','stopped','lost') or (run_outcome='completed') <> (coalesce(btrim(reply),'') <> '') then
  raise exception 'noteFailed' using errcode='22023'; end if;
 update public.note_runs set outcome=run_outcome, closed_at=now(),
  reply=case when run_outcome='completed' then left(close_note_run.reply, 200000) end
  where note_id=message and outcome is null and run_id is not distinct from run returning * into r;
 if r.note_id is null then return false; end if;
 if run_outcome='completed' then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,body,source,source_id,created_at)
   values (r.company_id, r.agent_id, 'agent', r.agent_name, 'card', r.card_id, r.agent_id,
    (select w.agent_id from public.work_cards w where w.company_id=r.company_id and w.id=r.card_id),
    (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=r.company_id and w.id=r.card_id),
    'note_reply',
           jsonb_build_object('reply_to', r.note_id), r.reply, 'note_runs', r.note_id, r.closed_at)
   on conflict (source,source_id) do nothing;
 end if;
 return true;
end $$;

ALTER FUNCTION public.close_note_run(message bigint, run text, run_outcome text, reply text, used_input bigint, used_output bigint) OWNER TO postgres;

create or replace function public.conversation_reply_card() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare chat public.conversations; agent public.hermes_agents; asked public.conversation_messages; stage bigint; card bigint;
begin
 select * into chat from public.conversations where id=new.conversation_id;
 select * into agent from public.hermes_agents where id=chat.agent_id and company_id=chat.company_id;
 if not found or agent.is_default then return null; end if;
 select * into asked from public.conversation_messages where conversation_id=chat.id and author='person' order by id limit 1;
 if asked.run_id is distinct from new.run_id
  or exists(select 1 from public.agent_rules where conversation_id=chat.id and run_id=new.run_id)
  or exists(select 1 from public.lead_made_agents where conversation_id=chat.id and run_id=new.run_id)
  or exists(select 1 from public.lead_agent_requests where conversation_id=chat.id and run_id=new.run_id) then return null; end if;
 -- A stage after review takes a Card only through an approval (approval_card_guard), which a new Card has not had.
 select id into stage from public.work_stages where company_id=chat.company_id and board_column='progress' and kind='before_review' order by position,id limit 1;
 if stage is null then return null; end if;
 insert into public.work_cards(company_id,stage_id,title,agent_id,conversation_id)
  values(chat.company_id,stage,public.chat_card_title(asked.body,agent.name),agent.id,chat.id)
  on conflict (conversation_id) where conversation_id is not null do nothing returning id into card;
 if card is not null then
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
   select h.company_id,h.from_agent,'agent',f.name,'card',card,h.to_agent,agent.id,chat.agent_id,'agent_handed_to',
    jsonb_build_object('agent_name',f.name,'to_name',t.name,'goal',h.goal),'agent_handovers',h.id,h.created_at
   from public.agent_handovers h
    join public.hermes_agents f on f.id=h.from_agent and f.company_id=h.company_id
    join public.hermes_agents t on t.id=h.to_agent and t.company_id=h.company_id
   where h.conversation_id=chat.id and h.company_id=chat.company_id
   order by h.id
   on conflict (source,source_id) do nothing;
 end if;
 return null;
end $$;

ALTER FUNCTION public.conversation_reply_card() OWNER TO postgres;

create or replace function public.handover_hand_to_agent(h bigint, run text, call text, agent_name text, goal text, context text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare r public.agent_handovers; target public.hermes_agents; handed public.agent_handovers; asker text; card bigint; chan uuid;
begin
 select * into r from public.agent_handovers where id=h;
 if r.conversation_id is not null then perform 1 from public.conversations c where c.id=r.conversation_id for no key update;
 elsif r.channel_message_id is not null then perform 1 from public.channel_messages x where x.id=r.channel_message_id for no key update; end if;
 -- Read again under the lock: a chain Stop ended meanwhile is no longer open.
 select * into r from public.agent_handovers where id=h;
 -- Only a Run that was offered the tool hands on: one started with none pinned (a job command's, or one the previous app
 -- version started) keeps nothing, whatever its reply holds.
 if r.id is null or r.answers_person or r.state<>'target' or r.target_run is distinct from run or coalesce(call,'')=''
  or coalesce(r.tools,'')='' or not public.handover_writer(h) then return jsonb_build_object('state','refused'); end if;
 if coalesce(agent_name,'')='' or coalesce(goal,'')='' then return jsonb_build_object('state','ignored'); end if;
 select * into target from public.hermes_agents a
  where a.company_id=r.company_id and a.id<>r.to_agent and a.profile is not null
   and lower(btrim(a.name))=lower(btrim(agent_name))
  order by a.id limit 1;
 if not found then return jsonb_build_object('state','ignored'); end if;
 insert into public.agent_handovers(company_id,conversation_id,channel_message_id,parent_id,run_id,call_id,from_agent,to_agent,goal,context)
  values(r.company_id,r.conversation_id,r.channel_message_id,h,run,call,r.to_agent,target.id,left(btrim(goal),500),nullif(left(btrim(coalesce(context,'')),2000),''))
  on conflict do nothing returning * into handed;
 if handed.id is not null then
  select a.name into asker from public.hermes_agents a where a.id=r.to_agent and a.company_id=r.company_id;
  if r.channel_message_id is not null then
   select m.channel_id into chan from public.channel_messages m where m.id=r.channel_message_id;
   select w.id into card from public.work_cards w where w.company_id=r.company_id and w.channel_id=chan;
  else
   select w.id into card from public.work_cards w where w.company_id=r.company_id and w.conversation_id=r.conversation_id;
  end if;
  if card is not null or r.channel_message_id is not null then
   insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
    values(r.company_id,r.to_agent,'agent',asker,case when card is null then 'agent' else 'card' end,card,target.id,
     (select w.agent_id from public.work_cards w where w.company_id=r.company_id and w.id=card),
     (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=r.company_id and w.id=card),
     'agent_handed_to',
     jsonb_build_object('agent_name',asker,'to_name',target.name,'goal',handed.goal,'channel_id',chan),'agent_handovers',handed.id,handed.created_at)
    on conflict (source,source_id) do nothing;
  end if;
 end if;
 return jsonb_build_object('state','created','agent',target.name);
end $$;

ALTER FUNCTION public.handover_hand_to_agent(h bigint, run text, call text, agent_name text, goal text, context text) OWNER TO postgres;

create or replace function public.lead_hand_to_agent(conversation uuid, run text, call text, agent_name text, goal text, context text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations; target public.hermes_agents; handed public.agent_handovers; asker text; main boolean;
 card bigint; card_agent uuid; stage bigint; first_words text;
begin
 select * into talk from public.conversations where id=conversation for no key update;
 -- A call that cannot be carried out answers as a value, never an error: the run that made it still closes.
 if not found or not exists(select 1 from public.conversation_messages m where m.conversation_id=conversation and m.author='person' and m.run_id=run)
  then return jsonb_build_object('state','refused'); end if;
 if talk.agent_id is null or not public.may_hand_to_agent(talk.company_id,talk.agent_id,talk.person_id)
  then return jsonb_build_object('state','refused'); end if;
 if exists(select 1 from public.stopped_runs s where s.conversation_id=conversation and s.run_id=run)
  then return jsonb_build_object('state','refused'); end if;
 if coalesce(agent_name,'') = '' or coalesce(goal,'') = '' then return jsonb_build_object('state','ignored'); end if;
 select * into target from public.hermes_agents a
  where a.company_id=talk.company_id and a.id<>talk.agent_id and a.profile is not null
   and lower(btrim(a.name))=lower(btrim(agent_name))
  order by a.id limit 1;
 if not found then return jsonb_build_object('state','ignored'); end if;
 insert into public.agent_handovers(company_id,conversation_id,run_id,call_id,from_agent,to_agent,goal,context)
  values(talk.company_id,conversation,run,call,talk.agent_id,target.id,btrim(goal),nullif(btrim(coalesce(context,'')),''))
  on conflict (conversation_id,run_id,call_id) do nothing returning * into handed;
 -- The same call again keeps nothing twice: one handover, and so one Card and one log row.
 if handed.id is not null then
  main:=public.is_company_lead(talk.company_id,talk.agent_id);
  select w.id,w.agent_id into card,card_agent from public.work_cards w where w.company_id=talk.company_id and w.conversation_id=conversation;
  if card is null and main then
   -- As #144's Card: the Company's first stage In progress, titled from the person's first message in this chat.
   select s.id into stage from public.work_stages s where s.company_id=talk.company_id and s.board_column='progress' and s.kind='before_review' order by s.position,s.id limit 1;
   if stage is not null then
    select m.body into first_words from public.conversation_messages m where m.conversation_id=conversation and m.author='person' order by m.id limit 1;
    insert into public.work_cards(company_id,stage_id,title,agent_id,conversation_id)
     values(talk.company_id,stage,public.chat_card_title(first_words,target.name),target.id,conversation)
     on conflict (conversation_id) where conversation_id is not null do nothing returning id into card;
    -- #354: when two handovers race, the second insert finds the first's Card and takes it, giving it the Agent it
    -- handed the work to as a later handover does, and keeping that Card's stage and title.
    if card is null then
     select w.id into card from public.work_cards w where w.company_id=talk.company_id and w.conversation_id=conversation;
     if card is not null then
      update public.work_cards set agent_id=target.id
       where company_id=talk.company_id and id=card and agent_id is distinct from target.id and archived_at is null; end if;
    end if;
   end if;
  elsif card is not null and main and card_agent is distinct from target.id then
   update public.work_cards set agent_id=target.id where company_id=talk.company_id and id=card and archived_at is null;
  end if;
  if card is not null then
   select a.name into asker from public.hermes_agents a where a.company_id=talk.company_id and a.id=talk.agent_id;
   -- The one who handed the work is the row's actor and the Agent it went to is the Agent the row is about, so a Member
   -- who does not see either one reads no row (company_log_read) and no name in the Card's crew (crew).
   insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at)
    values(talk.company_id,talk.agent_id,'agent',asker,'card',card,target.id,target.id,talk.agent_id,'agent_handed_to',
     jsonb_build_object('agent_name',asker,'to_name',target.name,'goal',handed.goal),'agent_handovers',handed.id,handed.created_at)
    on conflict (source,source_id) do nothing;
  end if;
 end if;
 return jsonb_build_object('state','created','agent',target.name);
end $$;

ALTER FUNCTION public.lead_hand_to_agent(conversation uuid, run text, call text, agent_name text, goal text, context text) OWNER TO postgres;

create or replace function public.mark_channel_hand_done(c uuid, channel uuid, card bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare handed public.reply_cards; m public.channel_messages; called public.channel_runs; writer text; body text; told bigint;
begin
 if not public.conversation_can_write(c) then raise exception 'channelNotAllowed' using errcode='42501'; end if;
 select * into handed from public.reply_cards r where r.id=card and r.kind='hand' and r.channel_message_id is not null for update;
 if not found then raise exception 'channelNotFound' using errcode='P0002'; end if;
 select * into m from public.channel_messages where id=handed.channel_message_id;
 if m.id is null or m.company_id<>c or m.channel_id<>channel or not public.in_channel(channel) then
  raise exception 'channelNotFound' using errcode='P0002'; end if;
 if handed.state='done' then return jsonb_build_object('state','done','at',handed.done_at,'first',false); end if;
 update public.reply_cards set state='done',done_by=auth.uid(),done_at=now() where id=handed.id returning * into handed;
 select name into writer from public.people where id=auth.uid();
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(handed.company_id,auth.uid(),'person',writer,'agent',
   (select r.agent_id from public.channel_runs r where r.message_id=handed.channel_message_id and r.ordinal=coalesce(handed.channel_ordinal,1)),
   'agent_hand_done',
   jsonb_build_object('hand',jsonb_build_object('title',handed.title),'private',true,'teller',auth.uid(),'channel_id',m.channel_id),
   'reply_card_answers',handed.id,handed.done_at)
  on conflict (source,source_id) do nothing;
 select * into called from public.channel_runs
  where message_id=handed.channel_message_id and ordinal=coalesce(handed.channel_ordinal,1);
 -- The pickup Run starts only for an Agent the presser may call in this channel (#354): one hidden from them, or since
 -- removed from the channel, gets none. The step is still recorded as done.
 if called.agent_id is not null and public.channel_agent(m.channel_id,auth.uid(),called.agent_id) then
  body:=public.hand_turn_message(writer,handed.title,handed.content->>'app',handed.done_at);
  insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key,hand_card)
   values(m.company_id,m.channel_id,'person',auth.uid(),coalesce(writer,''),body,gen_random_uuid(),handed.id) returning id into told;
  insert into public.channel_runs(message_id,ordinal,company_id,channel_id,agent_id,agent_name,session,input,instructions,rules)
   values(told,1,m.company_id,m.channel_id,called.agent_id,called.agent_name,md5(m.channel_id::text||':'||called.agent_id::text)::uuid,
    split_part(coalesce(writer,''),' ',1)||': '||body,null,public.agent_rules_in_force(called.agent_id));
 end if;
 return jsonb_build_object('state','done','at',handed.done_at,'first',true,'message',told);
end $$;

ALTER FUNCTION public.mark_channel_hand_done(c uuid, channel uuid, card bigint) OWNER TO postgres;

-- A note's mention is a waiting item on its Card too: it names the Card's two Agents for the rule above.

create or replace function public.note_mentions() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare writer text; card_title text; chosen public.hermes_agents;
begin
 if public.log_actor_kind(new.company_id, new.author_id) <> 'person' then return null; end if;
 if exists(select 1 from public.work_cards w where w.company_id=new.company_id and w.id=new.card_id and w.archived_at is not null) then return null; end if;
 select coalesce(btrim(name),'') into writer from public.people where id=new.author_id;
 select btrim(title) into card_title from public.work_cards where company_id=new.company_id and id=new.card_id;
 insert into public.waiting_items(company_id, person_id, kind, title, body, asked_by, card_id, note_id, card_agent_id, card_conversation_agent_id)
  select new.company_id, m.person_id, 'mention', left(coalesce(nullif(card_title,''), '#'||new.card_id), 300), left(new.body, 4000),
   left(coalesce(writer,''), 120), new.card_id, new.id,
   (select w.agent_id from public.work_cards w where w.company_id=new.company_id and w.id=new.card_id),
   (select v.agent_id from public.work_cards w join public.conversations v on v.id=w.conversation_id and v.company_id=w.company_id where w.company_id=new.company_id and w.id=new.card_id)
  from public.members m join public.people p on p.id=m.person_id
  where m.company_id=new.company_id and m.removed_at is null and m.person_id <> new.author_id and btrim(p.name) <> ''
   and (public.mention_at(new.body, p.name) > 0 or public.mention_at(new.body, split_part(btrim(p.name),' ',1)) > 0)
  on conflict (note_id, person_id) where note_id is not null do nothing;
 select * into chosen from public.hermes_agents where id=public.channel_mention(new.company_id, new.author_id, new.body);
 if chosen.id is not null then
  insert into public.note_runs(note_id, company_id, card_id, agent_id, agent_name, session, input, instructions, rules)
   values (new.id, new.company_id, new.card_id, chosen.id, chosen.name, md5('note:'||new.card_id||':'||chosen.id::text)::uuid,
           split_part(coalesce(writer,''),' ',1)||': '||new.body, nullif(btrim(chosen.instructions),''), public.agent_rules_in_force(chosen.id))
   on conflict (note_id) do nothing;
 end if;
 return null;
end $$;

ALTER FUNCTION public.note_mentions() OWNER TO postgres;
