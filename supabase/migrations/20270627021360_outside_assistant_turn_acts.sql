-- #2136 (ADR 0051): the acts an Outside assistant makes on a running Turn (steer, stop, answer a question, answer a
-- Permission request) each write one row of the Company's Activity log under the person's name, naming the Assistant and the
-- Agent, never the words. #2135's one-message function becomes the same rule with its act fixed, so the check of who wrote,
-- through which registered assistant and with which consent lives in one place. The Engine keeps the Turn, its questions and
-- its Permission requests, and gtmworks adds no table for any of them.
create function public.log_outside_assistant_act(c uuid, conversation uuid, act text, choice text) returns void
language plpgsql security definer set search_path='' as $$
declare talk public.conversations; client uuid; named text;
begin
 if act is null or act not in ('conversation_message','conversation_steer','conversation_stop','conversation_answer','conversation_permission')
  then raise exception 'outsideAssistantActUnknown' using errcode='22023'; end if;
 if choice is not null and (act<>'conversation_permission' or choice not in ('once','session','always','deny'))
  then raise exception 'outsideAssistantActUnknown' using errcode='22023'; end if;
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
   'agent',talk.agent_id,act,
   jsonb_build_object('private',true,'teller',auth.uid(),'conversation',conversation,'agent_name',(select a.name from public.hermes_agents a where a.id=talk.agent_id))
    ||case when choice is null then '{}'::jsonb else jsonb_build_object('choice',choice) end,
   'outside_assistant',nextval('public.outside_assistant_log_seq'),now(),named);
end $$;
revoke all on function public.log_outside_assistant_act(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function public.log_outside_assistant_act(uuid,uuid,text,text) to authenticated;

-- A message is the first of those acts; its own function keeps its name and its callers.
create or replace function public.log_outside_assistant_message(c uuid, conversation uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform public.log_outside_assistant_act(c,conversation,'conversation_message',null);
end $$;

comment on function public.log_outside_assistant_act(uuid,uuid,text,text) is
 'An act an Outside assistant made in a private Conversation (a message, a steer, a stop, an answer to a question or to a Permission request): its person, Agent and registered assistant in the Activity log, a Permission request''s choice, never words (#2136).';
