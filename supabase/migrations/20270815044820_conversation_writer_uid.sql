-- #4482: who wrote a message stays with it. The Engine names a message by its row, and gives it another in two ways: it
-- writes the session's rows again in the middle of a Turn (#4477), the message keeping its own uid; and a message a
-- provider's rate limit ended is cut and sent again at the limit's reset, a new message of the same writer. So a writer's
-- record keeps the message's uid beside its row and is found by it, and by its row while either side knows no uid
-- (lib/conversation-same-message.mjs says the same in the app); and the record moves to the row the message is sent
-- again on.
--
-- Two functions gain a last argument with a default: a call of the release before, by name and without it, still reaches them.
alter table public.conversation_writers add column if not exists message_uid text;
create index if not exists conversation_writers_uid on public.conversation_writers (conversation_id, message_uid);

-- A uid is told after its row, and may be told late: it is taken only while the record has that row or none, so it never
-- takes a record back from the row a retry moved it to.
drop function public.record_conversation_writer(uuid, uuid, uuid, uuid, bigint);
create function public.record_conversation_writer(c uuid, conversation uuid, send_key uuid, person uuid, message_row bigint default null, message_uid text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if c is null or conversation is null or send_key is null or person is null then raise exception 'conversationFailed' using errcode='22023'; end if;
 if not exists(select 1 from public.conversations v where v.id=conversation and v.company_id=c) then return false; end if;
 if not public.conversation_can_act(c,conversation,person)
  or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'conversationNotAllowed' using errcode='42501';
 end if;
 insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row,message_uid)
  values(c,conversation,send_key,person,record_conversation_writer.message_row,record_conversation_writer.message_uid)
  on conflict on constraint conversation_writers_pkey do nothing;
 if record_conversation_writer.message_row is not null then
  update public.conversation_writers w set message_row=record_conversation_writer.message_row,
    message_uid=coalesce(record_conversation_writer.message_uid,case when w.message_row=record_conversation_writer.message_row then w.message_uid end)
   where w.conversation_id=record_conversation_writer.conversation and w.send_key=record_conversation_writer.send_key and w.person_id=record_conversation_writer.person
    and (record_conversation_writer.message_uid is null or w.message_row is null or w.message_row=record_conversation_writer.message_row);
 end if;
 return exists(select 1 from public.conversation_writers w where w.conversation_id=record_conversation_writer.conversation and w.send_key=record_conversation_writer.send_key and w.person_id=record_conversation_writer.person);
end $$;
revoke all on function public.record_conversation_writer(uuid, uuid, uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.record_conversation_writer(uuid, uuid, uuid, uuid, bigint, text) to service_role;

-- The record of the message a retry cut, given the row the message was sent again on, and that row's uid once it is known.
-- Told in either order: a record already on the new row is the one the uid is for.
create function public.move_conversation_writer(conversation uuid, from_row bigint, from_uid text, to_row bigint, to_uid text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
 if conversation is null or from_row is null or to_row is null then raise exception 'conversationFailed' using errcode='22023'; end if;
 update public.conversation_writers w set message_row=to_row,message_uid=coalesce(to_uid,case when w.message_row=to_row then w.message_uid end)
  where w.conversation_id=conversation
   and (w.message_row=to_row or case when w.message_uid is not null and from_uid is not null then w.message_uid=from_uid else w.message_row=from_row end);
 return found;
end $$;
revoke all on function public.move_conversation_writer(uuid, bigint, text, bigint, text) from public, anon, authenticated;
grant execute on function public.move_conversation_writer(uuid, bigint, text, bigint, text) to service_role;

drop function public.conversation_writer_may_send(uuid, bigint);
create function public.conversation_writer_may_send(conversation uuid, message_row bigint, message_uid text default null) returns boolean
language sql stable security definer set search_path = '' as $$
 select coalesce((select public.conversation_may_send(v.company_id, v.id, coalesce(
   (select w.person_id from public.conversation_writers w where w.conversation_id=v.id
     and case when w.message_uid is not null and conversation_writer_may_send.message_uid is not null
      then w.message_uid=conversation_writer_may_send.message_uid else w.message_row=conversation_writer_may_send.message_row end
    order by w.created_at desc limit 1), v.person_id))
  from public.conversations v where v.id=conversation_writer_may_send.conversation), false);
$$;
revoke all on function public.conversation_writer_may_send(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.conversation_writer_may_send(uuid, bigint, text) to service_role;
