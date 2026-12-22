-- #99205: posts that wait on a person are part of Waiting on you (lab). A post sent for review waits on those who may
-- approve it, a post sent back waits on the person who made it, and an approved post whose time has come waits on those who
-- may publish it, until one of them has done so. Nothing is written: the list is worked out from the posts at each read, so
-- it never says a post waits that someone else has decided. An Agent's post sent back is the Agent's Task, not a person's.

create or replace function public.posts_waiting(c uuid) returns table(kind text, id bigint, title text, body text, asked_by text, created_at timestamptz, post_id uuid)
language sql stable security definer set search_path='' as $$
 select w.kind, ('x'||substr(md5(p.id::text),1,12))::bit(48)::bigint,
  left(coalesce(nullif(btrim(p.content->>'title'),''),nullif(btrim(p.content->>'caption'),''),''),200),
  case when w.kind='post_changes' then left(coalesce(p.decided_note,''),400) else '' end,
  coalesce(case when w.kind='post_changes' then (select d.name from public.people d where d.id=p.decided_by) end,
   (select g.name from public.hermes_agents g where g.id=p.maker_agent),(select m.name from public.people m where m.id=p.maker_person),''),
  case when w.kind='post_due' then p.at else coalesce(p.decided_at,p.updated_at) end, p.id
 from public.posts p
 cross join lateral (select case
  when p.status='review' and public.can_manage_company(c) then 'post_review'
  when p.status='changes' and p.maker_agent is null and p.maker_person=auth.uid() and public.conversation_can_write(c) then 'post_changes'
  when p.status='approved' and p.at<=now() and public.conversation_can_write(c) then 'post_due' end) w(kind)
 where p.company_id=c and p.shelved_at is null and p.status in ('review','changes','approved') and w.kind is not null
  and auth.uid() is not null and public.is_member(c)
 order by p.at nulls last, p.created_at limit 200;
$$;
revoke all on function public.posts_waiting(uuid) from public, anon;
grant execute on function public.posts_waiting(uuid) to authenticated;

-- The list as it was (20270515000000), with the posts and the post each of those rows is of.
drop function public.waiting_list(uuid);
create function public.waiting_list(c uuid) returns table(kind text, id bigint, title text, body text, asked_by text, card_id bigint, conversation_id uuid, created_at timestamptz, post_id uuid)
language plpgsql stable set search_path to '' set plan_cache_mode to 'force_generic_plan' as $$
#variable_conflict use_column
begin
 return query select * from (
  select i.kind, i.id, i.title, i.body, i.asked_by, i.card_id, i.conversation_id, i.created_at, null::uuid
   from public.waiting_items i
   where i.company_id=c and i.person_id=auth.uid() and i.resolved_at is null
    and i.agent_rule_id is null and i.channel_message_id is null and i.note_id is null
    and i.kind not in ('question','hand','permission')
  union all
  select 'agent_key'::text, k.id, g.name, ''::text, ''::text, null::bigint, null::uuid, k.created_at, null::uuid
   from public.agent_key_waits k
   join public.hermes_agents g on g.company_id=k.company_id and g.id=k.agent_id
   where k.company_id=c and public.agent_key_waits_shown(c)
  union all
  select w.kind, w.id, w.title, w.body, w.asked_by, null::bigint, null::uuid, w.created_at, w.post_id from public.posts_waiting(c) w
 ) x(kind,id,title,body,asked_by,card_id,conversation_id,created_at,post_id)
 order by created_at desc, id desc;
end $$;
revoke all on function public.waiting_list(uuid) from public;
grant execute on function public.waiting_list(uuid) to authenticated;

-- The page's one read names the list's columns, so it names the new one too.
create or replace function public.company_page_reads(s text) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,post_id,n)),
  'done',(select coalesce(jsonb_agg(jsonb_build_object('kind',i.kind,'id',i.id,'title',i.title,'body',i.body,'asked_by',i.asked_by,
    'card_id',i.card_id,'conversation_id',i.conversation_id,'created_at',i.created_at,'resolved_at',i.resolved_at)
    order by i.resolved_at desc,i.id desc),'[]'::jsonb)
   from public.waiting_items i where i.company_id=c.id and i.person_id=auth.uid() and i.resolved_at is not null
    and i.agent_rule_id is null and i.channel_message_id is null and i.note_id is null
    and i.kind not in ('question','hand','permission')))
 from public.companies c where c.slug=s;
$$;
