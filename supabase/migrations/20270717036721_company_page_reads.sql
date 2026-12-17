-- #3672: what a Company page reads of its Company for the signed-in Member, in one call (ADR 0069). The Company's
-- layout drew its Shell and page from about a dozen reads asked together once the Company was found among the reader's
-- own: their Membership and every Member's face, whether they made the install, the Agents, their looks, each Agent's
-- face state, the reader's Conversations, the Agents they are shown with each one's profile, when they last opened each
-- team chat, the Add-ons on, their sidebar view and what waits on them. Each was its own request to the database's API,
-- and each one's share of the web process's one thread made the page slower on a busy install, where a Member's page
-- that a frozen candidate held was drawn again (the pair handoff's blind limit). This asks them all at once, named by the
-- Company's address, so the page asks it beside its sign-in check (public.session_person) and the reader's Companies,
-- before either answers. It runs as the reader (security invoker): every row is read as their own request read it, under
-- the same row-level security, and every function it calls answers as it did for them. A Company the reader is not a
-- Member of answers null. It names the person it read for, and the page takes it only when its sign-in check named that
-- same person (lib/company-page-reads). It changes nothing, and nothing in it is kept.
create function public.company_page_reads(s text) returns jsonb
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
   from public.conversations v where v.company_id=c.id and v.agent_id is not null),
  'seen',(select coalesce(jsonb_agg(to_jsonb(g)-'n' order by n),'[]'::jsonb) from public.company_app_agents(c.id) with ordinality g(agent,name,connection,profile,main,own,n)),
  'team_opened',(select coalesce(jsonb_agg(to_jsonb(t)-'n' order by n),'[]'::jsonb) from public.team_chat_opened(c.id) with ordinality t(agent,opened_at,n)),
  'addons_on',to_jsonb(public.addons_on(c.id)),
  'sidebar_view',public.sidebar_view_kept(c.id),
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,n)))
 from public.companies c where c.slug=s;
$$;
revoke all on function public.company_page_reads(text) from public,anon,service_role;
grant execute on function public.company_page_reads(text) to authenticated;
