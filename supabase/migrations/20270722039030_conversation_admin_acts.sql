-- #3903: an Administrator writes and acts in any Conversation of their Company, and each person's message keeps who
-- wrote it. The row 'conversation_writers' is about people (ADR 0033): it joins a person's message to the Engine's
-- message by the send key (#2755) or the Engine's row number, and never keeps the message's words. The acts use
-- conversation_can_act, the same owner-or-Company-Administrator clause as #3902's read policies; the owner's own
-- marks (pin, read/unread) keep their own-only rules.

create table if not exists public.conversation_writers (
    company_id uuid not null,
    conversation_id uuid not null,
    send_key uuid not null,
    person_id uuid not null,
    message_row bigint,
    created_at timestamp with time zone default now() not null,
    primary key (conversation_id, send_key),
    foreign key (conversation_id, company_id) references public.conversations(id, company_id) on delete cascade,
    foreign key (person_id) references public.people(id) on delete cascade
);

alter table public.conversation_writers enable row level security;
revoke all on table public.conversation_writers from public, anon;
grant select on table public.conversation_writers to authenticated;
grant all on table public.conversation_writers to service_role;

create index if not exists conversation_writers_row on public.conversation_writers (conversation_id, message_row);
create index if not exists conversation_writers_person on public.conversation_writers (company_id, conversation_id, person_id);

drop policy if exists conversation_writers_read on public.conversation_writers;
create policy conversation_writers_read on public.conversation_writers for select to authenticated using (
 exists(select 1 from public.conversations c
  where c.id=conversation_writers.conversation_id and c.company_id=conversation_writers.company_id
   and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

create or replace function public.conversation_can_act(c uuid, conversation uuid, person uuid DEFAULT auth.uid()) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select person is not null and exists(select 1 from public.conversations v
  where v.id=conversation and v.company_id=c
   and (v.person_id=person or exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role='owner')));
$$;

create or replace function public.record_conversation_writer(c uuid, conversation uuid, send_key uuid, person uuid, message_row bigint DEFAULT NULL::bigint) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if c is null or conversation is null or send_key is null or person is null then raise exception 'conversationFailed' using errcode='22023'; end if;
 if not exists(select 1 from public.conversations v where v.id=conversation and v.company_id=c) then return false; end if;
 if not public.conversation_can_act(c,conversation,person)
  or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'conversationNotAllowed' using errcode='42501';
 end if;
 insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row)
  values(c,conversation,send_key,person,record_conversation_writer.message_row)
  on conflict on constraint conversation_writers_pkey do nothing;
 if record_conversation_writer.message_row is not null then
  update public.conversation_writers w set message_row=record_conversation_writer.message_row
   where w.conversation_id=record_conversation_writer.conversation and w.send_key=record_conversation_writer.send_key and w.person_id=record_conversation_writer.person;
 end if;
 return exists(select 1 from public.conversation_writers w where w.conversation_id=record_conversation_writer.conversation and w.send_key=record_conversation_writer.send_key and w.person_id=record_conversation_writer.person);
end $$;

create or replace function public.archive_conversations(c uuid, chats uuid[]) RETURNS SETOF uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationArchiveNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.conversations o where o.company_id=c and o.id=any(chats) and public.conversation_can_act(c,o.id) and o.archived_at is null order by o.id loop
  perform 1 from public.conversations x where x.id=v and x.archived_at is null for update;
  if not found then continue; end if;
  update public.conversations x set archived_at=now(), archived_by=auth.uid() where x.id=v;
  perform public.log_conversation_archive(v,true,auth.uid());
  return next v;
 end loop;
end $$;

create or replace function public.restore_conversations(c uuid, chats uuid[]) RETURNS SETOF uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationRestoreNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.conversations o where o.company_id=c and o.id=any(chats) and public.conversation_can_act(c,o.id) and o.archived_at is not null order by o.id loop
  update public.conversations x set archived_at=null, archived_by=null where x.id=v and x.archived_at is not null;
  if found then perform public.log_conversation_archive(v,false,auth.uid()); return next v; end if;
 end loop;
end $$;

create or replace function public.conversation_deletable(c uuid, chat uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationDeleteNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.conversations o where o.id=chat and o.company_id=c and public.conversation_can_act(c,o.id)) then return false; end if;
 begin
  delete from public.waiting_items w where w.conversation_id=chat;
  delete from public.conversations x where x.id=chat;
  raise exception 'conversationDeleteTried' using errcode='GW001';
 exception
  when foreign_key_violation then return false;
  when sqlstate 'GW001' then return true;
 end;
end $$;

create or replace function public.delete_conversation(c uuid, chat uuid, title text, session text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare me uuid:=auth.uid(); talk public.conversations; said text:=left(btrim(regexp_replace(coalesce(title,''),'\s+',' ','g')),200);
begin
 if me is null or not public.is_member(c) then raise exception 'conversationDeleteNotAllowed' using errcode='42501'; end if;
 -- The person's row is locked before it is read, so of two deletes at once the second finds it gone and logs nothing.
 perform 1 from public.conversations x where x.id=chat and x.company_id=c and public.conversation_can_act(c,chat,me) for update;
 select o.* into talk from public.conversations o where o.id=chat and o.company_id=c and public.conversation_can_act(c,chat,me);
 if talk.id is null then return false; end if;
 if talk.hermes_session_id is distinct from session then raise exception 'conversationSessionChanged' using errcode='GW002'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,action,details,source,source_id,created_at)
  values(c,me,'person',coalesce((select p.name from public.people p where p.id=me),''),'agent',null,talk.agent_id,'conversation_deleted',
   jsonb_build_object('title',coalesce(nullif(said,''),talk.agent_name),'private',true,'teller',me),
   'conversation_deletes',nextval('public.conversation_delete_log_ids'),now());
 delete from public.waiting_items w where w.conversation_id=chat;
 delete from public.conversations x where x.id=chat;
 return true;
end $$;

create or replace function public.branch_conversation_row(c uuid, person uuid, original uuid, conversation uuid, session text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare o public.conversations; held public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations where id=original;
 if not found or not public.conversation_can_act(c,original,person) or o.company_id<>c or o.agent_id is null or not public.agent_visible_to(c,person,o.agent_id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- One row for one session, however many passes or workers ask at once.
 perform pg_advisory_xact_lock(hashtext('branch_conversation:'||session)::bigint);
 select * into held from public.conversations v where v.hermes_session_id=session order by v.created_at, v.id limit 1;
 if found then
  if held.company_id=c and held.person_id=person and held.agent_id=o.agent_id then return held.id; end if;
  return null;
 end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return (select v.id from public.conversations v where v.id=conversation and v.company_id=c and v.person_id=person and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $_$;

create or replace function public.hold_conversation_session(conversation uuid, person uuid, held text, session text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
 with written as (
  update public.conversations v set hermes_session_id=session
  where v.id=conversation and public.conversation_can_act(v.company_id, v.id, person) and v.hermes_session_id in (held,session) and session ~ '^[A-Za-z0-9_.:-]{1,200}$'
   and exists(select 1 from public.members m where m.company_id=v.company_id and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  returning 1)
 select exists(select 1 from written);
$_$;

create or replace function public.queue_conversation_turn(conversation uuid, c uuid, agent uuid, message_key uuid, message text, open_only boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations; chosen public.hermes_agents; queued public.conversation_queued_turns; noted public.conversation_notes; addressee record; writer text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if message is null or length(message) not between 0 and 200000 or message_key is null then raise exception 'conversationNotFound' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 select * into existing from public.conversations where id=conversation;
 if found and (not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is distinct from agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if open_only then
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(conversation,c,auth.uid(),agent,chosen.name) on conflict (id) do nothing;
  return jsonb_build_object('state','opened');
 end if;
 -- A send key already answered keeps its answer, before anything is resolved again.
 if exists(select 1 from public.conversation_messages m where m.conversation_id=conversation and m.send_key=message_key and m.author='person') then
  return jsonb_build_object('state','sent');
 end if;
 select * into noted from public.conversation_notes n where n.conversation_id=conversation and n.send_key=message_key;
 if found then
  if noted.person_id<>auth.uid() then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  return jsonb_build_object('state','note');
 end if;
 select * into queued from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key;
 if found then
  if queued.person_id<>auth.uid() then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  return jsonb_build_object('state',case when queued.failed_at is not null then 'failed' else 'queued' end);
 end if;
 if exists(select 1 from public.reply_cards r where r.conversation_id=conversation and r.kind='question' and r.answer_key=message_key) then
  return jsonb_build_object('state','answered');
 end if;
 select name into writer from public.people where id=auth.uid();
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(conversation,c,auth.uid(),agent,chosen.name) on conflict (id) do nothing;
 -- A key already reserved for a run is a retry of that run, never a note.
 if not exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key) then
  select * into addressee from public.conversation_addressee(c,message);
  if addressee.person is not null then
   insert into public.conversation_notes(company_id,conversation_id,person_id,author_name,addressed_to,addressed_name,body,send_key)
    values(c,conversation,auth.uid(),coalesce(writer,''),addressee.person,addressee.name,message,message_key) on conflict (conversation_id,send_key) do nothing;
   return jsonb_build_object('state','note');
  end if;
 end if;
 insert into public.conversation_queued_turns(conversation_id,send_key,company_id,person_id,agent_id,message)
  values(conversation,message_key,c,auth.uid(),agent,message) on conflict (conversation_id,send_key) do nothing;
 -- The message is the chat's newest from now (#764): the sidebar lists the chat by it before its Run stores it.
 update public.conversations set last_message_at=now() where id=conversation and last_message_at<now();
 return jsonb_build_object('state','queued');
end $$;

create or replace function public.reserve_conversation_files(conversation uuid, c uuid, message_key uuid, files jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations;
begin
 perform pg_advisory_xact_lock(hashtextextended('conversation_files:'||conversation::text||':'||message_key::text,0));
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or message_key is null or files is null or jsonb_typeof(files)<>'array'
  or jsonb_array_length(files) not between 1 and 5 then
  raise exception 'conversationFilesInvalid' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(files) as chosen(file)
   where coalesce(file->>'content_type','') not in ('image/png','image/jpeg','image/gif','image/webp')) then
  raise exception 'conversationFilesInvalid' using errcode='22023'; end if;
 select * into existing from public.conversations where id=conversation;
 if not found or not public.conversation_can_act(c,conversation) or existing.company_id<>c then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if exists(select 1 from public.conversation_attachments a
   join public.conversation_messages m on m.id=a.message_id
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key
    and m.author='person' and m.person_id=auth.uid()) then
  return -1; end if;
 if exists(select 1 from public.conversation_attachments a where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key)
  and (exists(select 1 from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key
    and q.started_at is null and q.failed_at is null)
   or exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key
    and r.abandoned_at is null)) then
  return -2; end if;
 if exists(select 1 from public.conversation_attachments a
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is not null) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 insert into public.conversation_attachments(company_id,conversation_id,send_key,position,message_id,name,content_type,size,path)
  select c,conversation,message_key,place,
   (select m.id from public.conversation_messages m where m.conversation_id=conversation and m.send_key=message_key and m.author='person' order by m.id limit 1),
   file->>'name',file->>'content_type',(file->>'size')::bigint,
   c::text||'/conversations/'||conversation::text||'/'||message_key::text||'-'||place::text
  from jsonb_array_elements(files) with ordinality as chosen(file,ord)
  cross join lateral (select coalesce(nullif(file->>'position','')::smallint,(ord-1)::smallint) as place) p
  where not exists(select 1 from public.conversation_attachments a
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.position=p.place)
  on conflict (company_id,path) do nothing;
 return (select count(*)::integer from public.conversation_attachments a
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key);
end;
$$;

create or replace function public.reserve_conversation_files(conversation uuid, c uuid, message_key uuid, files jsonb, attempt uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations;
begin
 perform pg_advisory_xact_lock(hashtextextended('conversation_files:'||conversation::text||':'||message_key::text,0));
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or message_key is null or attempt is null or files is null or jsonb_typeof(files)<>'array'
  or jsonb_array_length(files) not between 1 and 5 then
  raise exception 'conversationFilesInvalid' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(files) as chosen(file)
   where coalesce(file->>'content_type','') not in ('image/png','image/jpeg','image/gif','image/webp')) then
  raise exception 'conversationFilesInvalid' using errcode='22023'; end if;
 select * into existing from public.conversations where id=conversation;
 if not found or not public.conversation_can_act(c,conversation) or existing.company_id<>c then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if exists(select 1 from public.conversation_attachments a
   join public.conversation_messages m on m.id=a.message_id
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key
    and m.author='person' and m.person_id=auth.uid()) then
  return -1; end if;
 if exists(select 1 from public.conversation_attachments a where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key)
  and (exists(select 1 from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key
    and q.started_at is null and q.failed_at is null)
   or exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key
    and r.abandoned_at is null)) then
  return -2; end if;
 if exists(select 1 from public.conversation_attachments a
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is not null) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 insert into public.conversation_attachments(company_id,conversation_id,send_key,position,message_id,name,content_type,size,path)
  select c,conversation,message_key,place,
   (select m.id from public.conversation_messages m where m.conversation_id=conversation and m.send_key=message_key and m.author='person' order by m.id limit 1),
   file->>'name',file->>'content_type',(file->>'size')::bigint,
   c::text||'/conversations/'||conversation::text||'/'||message_key::text||'-'||attempt::text||'-'||place::text
  from jsonb_array_elements(files) with ordinality as chosen(file,ord)
  cross join lateral (select coalesce(nullif(file->>'position','')::smallint,(ord-1)::smallint) as place) p
  where not exists(select 1 from public.conversation_attachments a
   where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.position=p.place)
  on conflict (company_id,path) do nothing;
 update public.conversation_attachments a
  set holders=case when attempt=any(a.holders) then a.holders else array_append(a.holders,attempt) end,held_at=now()
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is null;
 return (select count(*)::integer from public.conversation_attachments a
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key);
end;
$$;

create or replace function public.conversation_agent(conversation uuid, c uuid) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into existing from public.conversations where id=conversation;
 if not found then return null; end if;
 if not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is null then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 return existing.agent_id;
end;
$$;

create or replace function public.answer_question(c uuid, conversation uuid, card bigint, choice integer, answer text, answer_key uuid, picks integer[] DEFAULT NULL::integer[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations; asked public.reply_cards; said jsonb;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into talk from public.conversations v where v.id=conversation and v.company_id=c;
 if not found or not public.conversation_can_act(c,conversation) or not public.can_see_agent(c,talk.agent_id) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if answer_question.answer_key is null then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
 -- Picks name their card, and are the whole answer.
 if picks is not null and (card is null or choice is not null or answer is not null) then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
 if card is null then
  -- Typed words while a question is open are its answer, unless they are a message already queued under this key (a
  -- retried send whose first answer was lost): that turn starts after the Run, so claiming it too would send it twice.
  -- Under reserve_conversation_turn's lock, so the queue and the claim never both take one send.
  perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
  if exists(select 1 from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=answer_question.answer_key) then return 'none'; end if;
  -- Keys before addressees, as reserve_conversation_turn: a send already kept as a note stays that note, and one
  -- already claimed as the answer stays that answer.
  if exists(select 1 from public.conversation_notes n where n.conversation_id=conversation and n.send_key=answer_question.answer_key) then return 'none'; end if;
  if exists(select 1 from public.reply_cards r where r.conversation_id=conversation and r.kind='question' and r.answer_key=answer_question.answer_key) then return 'claimed'; end if;
  select * into asked from public.reply_cards r where r.conversation_id=conversation and r.kind='question' and r.state in ('open','sending')
   order by r.id limit 1 for update;
  if not found then return 'none'; end if;
  -- Only while a question waits: a note to a person ("@Sara …") stays a note, as reserve_conversation_turn makes it.
  if exists(select 1 from public.conversation_addressee(c,answer)) then return 'none'; end if;
 else
  select * into asked from public.reply_cards r where r.id=card and r.conversation_id=conversation and r.kind='question' for update;
  if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 end if;
 if asked.answer_key=answer_question.answer_key then return 'claimed'; end if;
 if asked.state<>'open' then return case when asked.state='closed' then 'closed' else 'taken' end; end if;
 -- A slower closer may have kept this question after another ended its Run: nothing waits for an answer any more, so it
 -- closes here rather than holding the Conversation's one open question for good.
 if exists(select 1 from public.conversation_run_ends u where u.conversation_id=conversation and u.run_id=asked.run_id) then
  update public.reply_cards set state='closed' where id=asked.id and state='open';
  return 'closed';
 end if;
 if picks is not null then
  -- One or more of a several-pick question's choices, each once, kept in the order they were offered.
  if not coalesce((asked.content->>'multiple')::boolean,false) or cardinality(picks)<1 or array_position(picks,null) is not null
   or exists(select 1 from unnest(picks) p where p<0 or p>=jsonb_array_length(asked.content->'choices'))
   or (select count(distinct p) from unnest(picks) p)<>cardinality(picks) then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
  -- Two choices may read alike: each text is kept once, at its first pick, so the card stays one reply_card_valid keeps.
  said:=(select jsonb_agg(text order by first) from (select asked.content->'choices'->p as text,min(p) as first from unnest(picks) p group by 1) picked);
 elsif choice is not null then
  if (asked.content->>'multiple')::boolean or choice<0 or choice>=jsonb_array_length(asked.content->'choices') then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
  said:=asked.content->'choices'->choice;
 else
  if answer is null or btrim(answer,E' \t\r\n')='' or length(answer)>20000 then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
  said:=to_jsonb(answer);
 end if;
 if said is null or jsonb_typeof(said)='string' and (btrim(said#>>'{}',E' \t\r\n')='' or length(said#>>'{}')>20000) then raise exception 'questionAnswerInvalid' using errcode='22023'; end if;
 update public.reply_cards set state='sending',content=asked.content||jsonb_build_object('answer',said),answered_by=auth.uid(),answered_at=now(),
  answer_key=answer_question.answer_key where id=asked.id;
 return 'claimed';
end $$;

create or replace function public.decide_permission(c uuid, conversation uuid, card bigint, choice text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations; asked public.reply_cards;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into talk from public.conversations v where v.id=conversation and v.company_id=c;
 if not found or not public.conversation_can_act(c,conversation) or not public.can_see_agent(c,talk.agent_id) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into asked from public.reply_cards r where r.id=card and r.conversation_id=conversation and r.kind='permission' for update;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if asked.state in ('sending','decided') then
  return jsonb_build_object('state','decided','choice',asked.content->'choice','at',asked.decided_at,'first',false); end if;
 if asked.state<>'open' then return jsonb_build_object('state','closed','choice',null,'at',null,'first',false); end if;
 -- A slower closer may have kept this request after another ended its Run: nothing waits for it any more.
 if exists(select 1 from public.conversation_run_ends u where u.conversation_id=conversation and u.run_id=asked.run_id) then
  update public.reply_cards set state='closed' where id=asked.id;
  return jsonb_build_object('state','closed','choice',null,'at',null,'first',false);
 end if;
 if decide_permission.choice is null or not asked.content->'choices' ? decide_permission.choice then raise exception 'permissionChoiceInvalid' using errcode='22023'; end if;
 if not decide_permission.choice=any(public.permission_choices(c)) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 update public.reply_cards set state='sending',content=asked.content||jsonb_build_object('choice',decide_permission.choice),decided_by=auth.uid(),decided_at=now()
  where id=asked.id returning * into asked;
 return jsonb_build_object('state','decided','choice',decide_permission.choice,'at',asked.decided_at,'first',true);
end $$;

create or replace function public.begin_permission_delivery(c uuid, conversation uuid) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare chat public.conversations; taken timestamptz;
begin
 select * into chat from public.conversations v where v.id=conversation and v.company_id=c and public.conversation_can_act(c,conversation) and v.agent_id is not null;
 if not found or not public.is_member(c) or not ('always'=any(public.permission_choices(c))) then
  raise exception 'conversationNotAllowed' using errcode='42501';
 end if;
 insert into public.agent_permission_revokes as h(agent_id,company_id,held_by,held_until) values(chat.agent_id,c,auth.uid(),now()+interval '60 seconds')
  on conflict (agent_id) do update set company_id=excluded.company_id,held_by=excluded.held_by,held_until=excluded.held_until where h.held_until<=now()
  returning h.held_until into taken;
 return taken;
end $$;

create or replace function public.record_permission_allowed(c uuid, conversation uuid, entries text[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare chat public.conversations; kept integer;
begin
 select * into chat from public.conversations v where v.id=conversation and v.company_id=c and public.conversation_can_act(c,conversation) and v.agent_id is not null;
 if not found or not public.is_member(c) or not ('always'=any(public.permission_choices(c))) then return 0; end if;
 if entries is null or cardinality(entries)>20 then return 0; end if;
 insert into public.agent_permission_allowed(company_id,agent_id,entry,allowed_by)
  select c,chat.agent_id,e,auth.uid() from unnest(entries) e where length(e) between 1 and 1000;
 get diagnostics kept=row_count;
 return kept;
end $$;

create or replace function public.refuse_conversation_model(c uuid, conversation uuid, refused jsonb) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if refused is null or jsonb_typeof(refused)='null' then return false; end if;
 update public.conversations cv set model=cv.model_before, model_before=null
  where cv.id=conversation and cv.company_id=c and public.conversation_can_act(c,conversation) and public.is_member(c) and cv.model=refused;
 return found;
end $$;

create or replace function public.set_conversation_model(c uuid, conversation uuid, choice jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into talk from public.conversations cv where cv.id=conversation and cv.company_id=c and public.conversation_can_act(c,conversation) and public.is_member(c) for update;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if jsonb_typeof(choice)='null' then choice:=null; end if;
 if not public.model_choice_valid(choice) then raise exception 'conversationModelInvalid' using errcode='22023'; end if;
 if talk.model is distinct from choice then
  update public.conversations set model_before=talk.model, model=choice where id=conversation;
 end if;
 return choice;
end $$;

create or replace function public.send_conversation_message(conversation uuid, c uuid, agent uuid, message text, message_key uuid, run text, started_on uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations; chosen public.hermes_agents; held public.conversation_run_reservations; writer text; saved bigint;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into held from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key;
 if found and (held.abandoned_at is not null or started_on is null or held.connection_id<>started_on or held.profile is distinct from chosen.profile) then
  raise exception 'conversationSendAgain' using errcode='55000'; end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(conversation,c,auth.uid(),agent,chosen.name) on conflict (id) do nothing;
 select * into existing from public.conversations where id=conversation;
 if not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is distinct from agent then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- A Member cannot register a run that belongs to another conversation: each copy would be closed again and its
 -- engine usage counted twice. The lock keeps two calls at once from both passing. A retry in the same conversation
 -- stays idempotent.
 perform pg_advisory_xact_lock(hashtextextended('conversation_run:'||coalesce(run,''),0));
 if exists(select 1 from public.conversation_messages where author='person' and run_id=run and conversation_id<>conversation) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select name into writer from public.people where id=auth.uid();
 insert into public.conversation_messages(company_id,conversation_id,author,person_id,author_name,body,send_key,run_id)
  values(c,conversation,'person',auth.uid(),coalesce(writer,''),message,message_key,run) on conflict do nothing returning id into saved;
 delete from public.conversation_run_reservations where conversation_id=conversation and send_key=message_key;
 return saved is not null;
end;
$$;

create or replace function public.discard_conversation_files(conversation uuid, c uuid, message_key uuid) RETURNS SETOF text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.conversations v where v.id=conversation and v.company_id=c and public.conversation_can_act(c,conversation)) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- Under the Conversation's turn lock (a turn is queued and claimed under it) and then the agents lock (a turn is
 -- recorded or failed, and a reservation begun, released, kept unknown or abandoned, under it), in the order every
 -- other function takes them, so neither changes while this decides.
 perform pg_advisory_xact_lock(hashtextextended('conversation_files:'||conversation::text||':'||message_key::text,0));
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if exists(select 1 from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key
   and q.started_at is null and q.failed_at is null)
  or exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key
   and r.abandoned_at is null) then
  return;
 end if;
 return query delete from public.conversation_attachments a
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is null
  returning a.path;
end;
$$;

create or replace function public.discard_conversation_files(conversation uuid, c uuid, message_key uuid, attempt uuid) RETURNS SETOF text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.conversations v where v.id=conversation and v.company_id=c and public.conversation_can_act(c,conversation)) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- Under the Conversation's turn lock (a turn is queued and claimed under it) and then the agents lock (a turn is
 -- recorded or failed, and a reservation begun, released, kept unknown or abandoned, under it), in the order every
 -- other function takes them, so neither changes while this decides.
 perform pg_advisory_xact_lock(hashtextextended('conversation_files:'||conversation::text||':'||message_key::text,0));
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if attempt is null then raise exception 'conversationFilesInvalid' using errcode='22023'; end if;
 update public.conversation_attachments a set holders=array_remove(a.holders,attempt)
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is null
   and attempt=any(a.holders);
 if exists(select 1 from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key
   and q.started_at is null and q.failed_at is null)
  or exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key
   and r.abandoned_at is null) then
  return;
 end if;
 return query delete from public.conversation_attachments a
  where a.conversation_id=conversation and a.company_id=c and a.send_key=message_key and a.message_id is null
   and (cardinality(a.holders)=0 or a.held_at<now()-interval '15 minutes')
  returning a.path;
end;
$$;

create or replace function public.log_outside_assistant_act(c uuid, conversation uuid, act text, choice text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations; client uuid; named text;
begin
 if act is null or act not in ('conversation_message','conversation_steer','conversation_stop','conversation_answer','conversation_permission')
  then raise exception 'outsideAssistantActUnknown' using errcode='22023'; end if;
 if choice is not null and (act<>'conversation_permission' or choice not in ('once','session','always','deny'))
  then raise exception 'outsideAssistantActUnknown' using errcode='22023'; end if;
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into talk from public.conversations v where v.id=conversation and v.company_id=c and public.conversation_can_act(c,conversation);
 if not found or talk.agent_id is null or not public.agent_visible_to(c,auth.uid(),talk.agent_id)
  then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 client:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'client_id';
 if client is null then raise exception 'outsideAssistantRequired' using errcode='42501'; end if;
 select btrim(left(btrim(regexp_replace(regexp_replace(coalesce(o.client_name,''),'[][[:cntrl:]]',' ','g'),'\s+',' ','g')),100))
  into named
  from auth.oauth_clients o
  where o.id=client::uuid and o.deleted_at is null
   and exists(select 1 from auth.oauth_consents s where s.user_id=auth.uid() and s.client_id=o.id and s.revoked_at is null);
 if named is null or named='' then raise exception 'outsideAssistantRequired' using errcode='42501'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at,via)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select p.name from public.people p where p.id=auth.uid()),
   'agent',talk.agent_id,act,
   jsonb_build_object('private',true,'teller',auth.uid(),'conversation',conversation,'agent_name',(select a.name from public.hermes_agents a where a.id=talk.agent_id))
    ||case when choice is null then '{}'::jsonb else jsonb_build_object('choice',choice) end,
   'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
end $$;

create or replace function public.conversation_stop_target(conversation uuid, c uuid) RETURNS TABLE(run text, profile text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare running record; named text;
begin
 if auth.uid() is null or not public.is_member(c) or not exists(select 1 from public.conversations cv where cv.id=conversation and cv.company_id=c)
  or not public.can_see_conversation_agent(c,conversation) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into running from public.conversation_open_run(conversation);
 if running.run is null then raise exception 'conversationNothingToStop' using errcode='P0002'; end if;
 if running.person<>auth.uid() and not public.is_company_owner(c) then raise exception 'conversationStopNotAllowed' using errcode='42501'; end if;
 select a.profile into named from public.conversations cv join public.hermes_agents a on a.id=cv.agent_id and a.company_id=cv.company_id where cv.id=conversation;
 return query select running.run,named;
end $$;

create or replace function public.stop_conversation_handovers(conversation uuid, c uuid) RETURNS TABLE(run text, profile text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare talk public.conversations;
begin
 select * into talk from public.conversations cv where cv.id=stop_conversation_handovers.conversation and cv.company_id=c;
 if auth.uid() is null or not public.is_member(c) or talk.id is null or not public.can_see_conversation_agent(c,talk.id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if not exists(select 1 from public.agent_handovers h where h.conversation_id=talk.id and h.state not in ('done','failed'))
  and not exists(select 1 from public.conversation_open_run(talk.id)) then return; end if;
 if talk.person_id is distinct from auth.uid() and not public.is_company_owner(c) then raise exception 'conversationStopNotAllowed' using errcode='42501'; end if;
 return query select s.run, s.profile from public.stop_open_handovers(talk.id,null) s;
end $$;

revoke all on function public.conversation_can_act(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.conversation_can_act(uuid, uuid, uuid) to service_role;
revoke all on function public.record_conversation_writer(uuid, uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.record_conversation_writer(uuid, uuid, uuid, uuid, bigint) to service_role;
