-- #2135 (ADR 0051): a message an Outside assistant sent in a private Conversation is one row of the Company's Activity log
-- under the person's name, naming the Assistant it came through and the Agent it went to, never the message's words. The
-- log gains the Assistant's name in `via`, for these rows and any act that follows (#2136, #2139); the Engine keeps the
-- Conversation and its words, and gtmworks adds no table for either.
alter table public.company_log add column via text;
alter table public.company_log add constraint company_log_via_check check (via is null or (
 via=btrim(via) and char_length(via) between 1 and 100 and via !~ '[[:cntrl:]]'));
alter table public.company_log drop constraint company_log_source_check;
-- The list carries every value main's later migrations added (`board_orchestration`, #2163), so re-adding it keeps them.
alter table public.company_log add constraint company_log_source_check check (source in (
 'work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards',
 'member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies',
 'channel_cards','channel_replies','conversation_archives','channel_archives','engine_dashboard','company_links',
 'conversation_deletes','company_addons','company_guests','board_orchestration','outside_assistant'));

-- A Conversation message has no row of its own to take a source id from (the Engine keeps the words), so its log rows take
-- theirs from a sequence, as an invitation's do.
create sequence public.outside_assistant_log_seq;
revoke all on sequence public.outside_assistant_log_seq from public,anon,authenticated,service_role;

-- One message a person's Outside assistant sent: the person, the Agent and the Assistant, with the Conversation for its
-- reader (a private row, as a Chat's events are), and none of its words. The browser's send already checked who may write;
-- this asks the same rule again, and that the Conversation is the person's own and its Agent still theirs to see.
-- The Assistant's name is never the caller's text: it is the registered OAuth client the request's token was issued to,
-- as Auth keeps it, and only while the person's consent to that client stands. A browser session, a revoked consent or a
-- caller-chosen name writes nothing, so no one can put another assistant's name on an Activity row by hand.
create function public.log_outside_assistant_message(c uuid, conversation uuid) returns void
language plpgsql security definer set search_path='' as $$
declare talk public.conversations; client uuid; named text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select * into talk from public.conversations v where v.id=conversation and v.company_id=c and v.person_id=auth.uid();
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
   'agent',talk.agent_id,'conversation_message',
   jsonb_build_object('private',true,'teller',auth.uid(),'conversation',conversation,'agent_name',(select a.name from public.hermes_agents a where a.id=talk.agent_id)),
   'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
end $$;
revoke all on function public.log_outside_assistant_message(uuid,uuid) from public,anon,service_role;
grant execute on function public.log_outside_assistant_message(uuid,uuid) to authenticated;

comment on column public.company_log.via is
 'The Outside assistant an act came through, from its registered OAuth client name; null for an act made in the browser (#2135).';
comment on function public.log_outside_assistant_message(uuid,uuid) is
 'A message an Outside assistant sent in a private Conversation: its person, Agent and registered assistant in the Activity log, never its words (#2135).';
