-- #2137 (ADR 0051): a message an Outside assistant wrote in an Agent's Team chat is one row of the Company's Activity log
-- under the person's name, naming the assistant it came through and the Agent whose chat it went to, never the message's
-- words. It is the Team chat's counterpart of log_outside_assistant_message (#2135): the same `via`, the same source and its
-- sequence, a different action. The Engine keeps the chat and its words; gtmworks adds no table.
-- Unlike a private Conversation, a Team chat is shared with every Member who may see the Agent, so the row is not private:
-- the Activity log's own read rule shows it to those who see the Agent.
-- The assistant's name is never the caller's text: it is the registered OAuth client the request's token was issued to, as
-- Auth keeps it, and only while the person's consent to that client stands.
create function public.log_outside_assistant_team_chat_message(c uuid, agent uuid) returns void
language plpgsql security definer set search_path='' as $$
declare client uuid; named text; found_name text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 select a.name into found_name from public.hermes_agents a where a.id=log_outside_assistant_team_chat_message.agent and a.company_id=c;
 if found_name is null or not public.agent_visible_to(c,auth.uid(),log_outside_assistant_team_chat_message.agent)
  then raise exception 'teamChatNotFound' using errcode='P0002'; end if;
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
   'agent',log_outside_assistant_team_chat_message.agent,'team_chat_message',
   jsonb_build_object('agent_name',found_name),
   'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
end $$;
revoke all on function public.log_outside_assistant_team_chat_message(uuid,uuid) from public,anon,service_role;
grant execute on function public.log_outside_assistant_team_chat_message(uuid,uuid) to authenticated;

comment on function public.log_outside_assistant_team_chat_message(uuid,uuid) is
 'A message an Outside assistant wrote in an Agent''s Team chat: its person, Agent and registered assistant in the Activity log, never its words (#2137).';
