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
-- log rows the removed features left stay read by the rule below.
drop policy if exists card_agent_visible on public.waiting_items;
drop policy if exists card_agent_visible_write on public.waiting_items;
drop policy if exists card_agent_visible on public.company_log;
drop policy if exists card_agent_visible_write on public.company_log;

-- A Channel's log row was read by its channel's Members alone. Channels are switched off, and their rows stay readable
-- as every other historical row of the Company's log, under the rule below.
drop policy if exists channel_archive_rows on public.company_log;

-- The Company's log keeps one rule: a Member reads its rows, an Agent hidden from them is left out, and a private row is
-- its actor's, its teller's, or one an Owner or a Manager may read. The Channel branches leave with Channels.
alter policy company_log_read on public.company_log using (
 public.is_member(company_id) and public.can_see_agent(company_id, agent_id) and public.can_see_agent(company_id, actor_id)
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
