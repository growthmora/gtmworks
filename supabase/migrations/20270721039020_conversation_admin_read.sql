-- #3902: an Administrator reads every Conversation in their Company. A Conversation is its owner's or any
-- Administrator's of its Company (members.role='owner', public.is_company_owner); a Manager is not. The read policies
-- of conversations and its child tables gain the same clause, and the page reads' own-Conversations list keeps naming
-- only the reader's rows, so another person's Conversation never counts as ones own in the sidebar.
alter policy conversations_read on public.conversations
 using (public.is_member(company_id) and public.can_see_agent(company_id,agent_id)
  and (person_id=auth.uid() or public.is_company_owner(company_id)));

alter policy conversation_messages_read on public.conversation_messages using (exists(select 1 from public.conversations c
 where c.id=conversation_messages.conversation_id and c.company_id=conversation_messages.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_notes_read on public.conversation_notes using (exists(select 1 from public.conversations c
 where c.id=conversation_notes.conversation_id and c.company_id=conversation_notes.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_queued_turns_read on public.conversation_queued_turns using (exists(select 1 from public.conversations c
 where c.id=conversation_queued_turns.conversation_id and c.company_id=conversation_queued_turns.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_run_ends_read on public.conversation_run_ends using (exists(select 1 from public.conversations c
 where c.id=conversation_run_ends.conversation_id and c.company_id=conversation_run_ends.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_run_ran_out_read on public.conversation_run_ran_out using (exists(select 1 from public.conversations c
 where c.id=conversation_run_ran_out.conversation_id and c.company_id=conversation_run_ran_out.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_run_resets_read on public.conversation_run_resets using (exists(select 1 from public.conversations c
 where c.id=conversation_run_resets.conversation_id and c.company_id=conversation_run_resets.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)));

alter policy conversation_attachments_read on public.conversation_attachments using (exists(select 1 from public.conversations c
 where c.id=conversation_attachments.conversation_id and c.company_id=conversation_attachments.company_id
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id)
  and public.can_see_agent(c.company_id,c.agent_id)));

alter policy conversation_file_read on storage.objects using (bucket_id='creatives' and (storage.foldername(name))[2]='conversations'
 and exists(select 1 from public.conversations c where c.id::text=(storage.foldername(name))[3] and c.company_id::text=(storage.foldername(name))[1]
  and (c.person_id=auth.uid() or public.is_company_owner(c.company_id)) and public.is_member(c.company_id) and public.can_see_agent(c.company_id,c.agent_id)));

create or replace function public.company_page_reads(s text) returns jsonb
language sql stable security invoker set search_path='' as $$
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
    'created_at',v.created_at,'last_message_at',v.last_message_at,'pinned_at',v.pinned_at,'read_at',v.read_at) order by v.created_at desc,v.id desc),'[]'::jsonb)
   from public.conversations v where v.company_id=c.id and v.agent_id is not null and v.person_id=auth.uid()),
  'seen',(select coalesce(jsonb_agg(to_jsonb(g)-'n' order by n),'[]'::jsonb) from public.company_app_agents(c.id) with ordinality g(agent,name,connection,profile,main,own,n)),
  'team_opened',(select coalesce(jsonb_agg(to_jsonb(t)-'n' order by n),'[]'::jsonb) from public.team_chat_opened(c.id) with ordinality t(agent,opened_at,n)),
  'addons_on',to_jsonb(public.addons_on(c.id)),
  'sidebar_view',public.sidebar_view_kept(c.id),
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,n)))
 from public.companies c where c.slug=s;
$$;
revoke all on function public.company_page_reads(text) from public,anon,service_role;
grant execute on function public.company_page_reads(text) to authenticated;
