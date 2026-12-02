-- #1261: a Member deletes a Conversation of their own. The Engine's session goes first (lib/conversation-session-marks.ts,
-- on the Engine's own route: docs/engine-probes/session-delete.md), then gtmworks's row, with what waits on it in
-- "Waiting on you" and one Activity log row naming who deleted it and its title, never its content. No table is added.
--
-- A Conversation made before its messages became the Engine's alone may still be named by the switched-off record
-- (#883, ADR 0036 item 6), whose rows stay untouched until its removal spec: such a row cannot leave, and gtmworks says so
-- before the Engine is asked, so the Engine's session is never deleted while gtmworks keeps the row.

-- "deleted a Conversation" in the Company log. A deletion leaves no row of its own to number it, so a sequence does.
create sequence public.conversation_delete_log_ids;
revoke all on sequence public.conversation_delete_log_ids from public,anon,authenticated,service_role;
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards','member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies','conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes'));

-- Whether one of the person's own Conversations can leave gtmworks: its removal is tried and always undone, so whatever
-- still names it (the switched-off record) answers, without this function naming any of it. False for a Conversation
-- that is not theirs or that something still names.
create function public.conversation_deletable(c uuid, chat uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationDeleteNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.own_conversations(c) o where o.id=chat) then return false; end if;
 begin
  delete from public.waiting_items w where w.conversation_id=chat;
  delete from public.conversations x where x.id=chat;
  raise exception 'conversationDeleteTried' using errcode='GW001';
 exception
  when foreign_key_violation then return false;
  when sqlstate 'GW001' then return true;
 end;
end $$;
revoke all on function public.conversation_deletable(uuid,uuid) from public,anon,service_role;
grant execute on function public.conversation_deletable(uuid,uuid) to authenticated;
comment on function public.conversation_deletable(uuid,uuid) is 'Whether one of the person''s own Conversations can be deleted in gtmworks (#1261): its removal tried and undone.';

-- The person's own Conversation removed once the Engine removed its session (#1261): one Activity log row where its other
-- events are (log_chat_event's place: its Agent's, the person's own), with who and the title the page drew, then what
-- waits on it in "Waiting on you", then the row. False when it is not theirs (or already gone). `session` is the Engine
-- session the caller deleted (null when it had none): a row whose session is now another one (a first message sent from
-- another tab meanwhile) is refused, `conversationSessionChanged`, so no session is left on the Engine with no row.
create function public.delete_conversation(c uuid, chat uuid, title text, session text) returns boolean
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); talk public.conversations; said text:=left(btrim(regexp_replace(coalesce(title,''),'\s+',' ','g')),200);
begin
 if me is null or not public.is_member(c) then raise exception 'conversationDeleteNotAllowed' using errcode='42501'; end if;
 -- The person's row is locked before it is read, so of two deletes at once the second finds it gone and logs nothing.
 perform 1 from public.conversations x where x.id=chat and x.company_id=c and x.person_id=me for update;
 select o.* into talk from public.own_conversations(c) o where o.id=chat;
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
revoke all on function public.delete_conversation(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function public.delete_conversation(uuid,uuid,text,text) to authenticated;
comment on function public.delete_conversation(uuid,uuid,text,text) is 'Deletes one of the person''s own Conversations once the Engine deleted its session (#1261), with one Activity log row naming who and its title.';
