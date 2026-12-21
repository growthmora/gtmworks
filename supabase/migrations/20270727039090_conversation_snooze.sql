-- #3909: a person's own snooze of a Conversation until a time. About people (ADR 0033): a person's own arrangement of
-- their list, per Company. The pinned Engine (Hermes v0.23.0) and Hermes Desktop have no snooze on a session
-- (hermes_state_schema.py sessions and gateway/platforms/api_server.py _handle_patch_session carry no snooze field),
-- so gtmworks keeps it on the Conversation's own row. `snoozed_at` is when the person set it, so the list read can bring
-- the Conversation back early when its Agent ends a new Turn in it (`conversations_read`/`personConversations`).

alter table public.conversations
 add column snoozed_until timestamp with time zone,
 add column snoozed_at timestamp with time zone;

comment on column public.conversations.snoozed_until is 'When the owner''s snooze of this Conversation ends (#3909); null with no snooze. The list read returns it then, or early after a Turn.';
comment on column public.conversations.snoozed_at is 'When the owner set the snooze (#3909): a later Turn activity than this returns the Conversation early to the list.';

-- Set or clear the signed-in person's own snooze of their Conversations: `until` null unsnoozes; otherwise the time it
-- returns. Only their own rows change, and only Conversations their Agent is visible on; an Administrator's snooze of
-- another person's Conversation is refused, since it is the owner's own mark.
create or replace function public.snooze_conversations(c uuid, chats uuid[], until timestamp with time zone) returns setof uuid
language sql security definer set search_path='' as $$
 update public.conversations v
 set snoozed_until=case when snooze_conversations.until is null then null else snooze_conversations.until end,
     snoozed_at=case when snooze_conversations.until is null then null else now() end
 where v.company_id=c and v.person_id=auth.uid() and v.id=any(chats) and public.is_member(c)
  and public.can_see_agent(c, v.agent_id)
 returning v.id;
$$;

revoke all on function public.snooze_conversations(uuid,uuid[],timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.snooze_conversations(uuid,uuid[],timestamp with time zone) to authenticated;

-- The Company's page reads now carry each Conversation's snooze columns too, so the sidebar's fast path reads the
-- person's own snooze like the rest of their row (#3672, #3909).
create or replace function public.company_page_reads(s text) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object(
  'company',c.id,
  'person',auth.uid(),
  'members',(select coalesce(jsonb_agg(jsonb_build_object('person_id',m.person_id,'role',m.role,
    'people',(select jsonb_build_object('id',p.id,'name',p.name,'photo',p.photo) from public.people p where p.id=m.person_id))),'[]'::jsonb)
   from public.members m where m.company_id=c.id and m.removed_at is null),
  'install_owner',public.is_install_owner(),
  'agents',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'connection_id',a.connection_id,'name',a.name,'is_default',a.is_default,
    'requested_by',a.requested_by,'requester_opened_at',a.requester_opened_at) order by a.name),'[]'::jsonb)
   from public.hermes_agents a where a.company_id=c.id),
  'looks',(select coalesce(jsonb_agg(jsonb_build_object('agent_id',l.agent_id,'shape',l.shape,'colour',l.colour,'temperament',l.temperament,
    'kept_name',l.kept_name,'auto_shape',l.auto_shape,'auto_colour',l.auto_colour,'auto_temperament',l.auto_temperament,
    'picked_shape',l.picked_shape,'picked_colour',l.picked_colour,'picked_temperament',l.picked_temperament,'changed_at',l.changed_at)),'[]'::jsonb)
   from public.agent_looks l where l.company_id=c.id),
  'faces',(select coalesce(jsonb_agg(to_jsonb(f)-'n' order by n),'[]'::jsonb) from public.agent_face_states(c.id) with ordinality f(agent,state,working,waiting,failed_at,failed_conversation,failed_channel,failed_card,last_work_at,created_at,woken_at,n)),
  'conversations',(select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'agent_id',v.agent_id,'agent_name',v.agent_name,'hermes_session_id',v.hermes_session_id,
    'created_at',v.created_at,'last_message_at',v.last_message_at,'pinned_at',v.pinned_at,'read_at',v.read_at,
    'snoozed_until',v.snoozed_until,'snoozed_at',v.snoozed_at) order by v.created_at desc,v.id desc),'[]'::jsonb)
   from public.conversations v where v.company_id=c.id and v.agent_id is not null and v.person_id=auth.uid()),
  'seen',(select coalesce(jsonb_agg(to_jsonb(g)-'n' order by n),'[]'::jsonb) from public.company_app_agents(c.id) with ordinality g(agent,name,connection,profile,main,own,n)),
  'team_opened',(select coalesce(jsonb_agg(to_jsonb(t)-'n' order by n),'[]'::jsonb) from public.team_chat_opened(c.id) with ordinality t(agent,opened_at,n)),
  'addons_on',to_jsonb(public.addons_on(c.id)),
  'sidebar_view',public.sidebar_view_kept(c.id),
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,n)))
 from public.companies c where c.slug=s;
$$;

revoke all on function public.company_page_reads(text) from public, anon, service_role;
grant execute on function public.company_page_reads(text) to authenticated;
