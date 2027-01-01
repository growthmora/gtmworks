-- #5938 (ADR 0105): who paused a Company's Agents, or one of them, since when and why, for the line on every screen; each press
-- and each lift once in the Activity log; and the alert of a Pause the main Agent pressed by itself. The stop is Hermes's and the
-- plugin keeps what stands beside it (gtmworks-plugin/pause.py): this is what gtmworks last read of the people's side of it, so
-- every screen says it while the Engine is away.
create table public.agent_pauses (
 company_id uuid primary key references public.companies(id) on delete cascade,
 -- When the Engine answered, by its own clock: an answer older than the one kept changes nothing.
 read_at double precision not null,
 -- The last press or lift the Activity log has.
 seq bigint not null default 0,
 -- [{id, scope: 'team' or an Agent's profile, person: null for the main Agent itself, reason, at}]
 standing jsonb not null default '[]'::jsonb check (jsonb_typeof(standing)='array')
);
comment on table public.agent_pauses is 'Who paused a Company''s Agents, when and why, as last read beside the Engine''s own stop, and how far its presses and lifts are in the Activity log (#5938).';
alter table public.agent_pauses enable row level security;
revoke all on public.agent_pauses from public, anon, authenticated;
grant select on public.agent_pauses to service_role;

alter table public.company_alerts drop constraint company_alerts_kind_check, add constraint company_alerts_kind_check
 check (kind in ('ai_account','app','routine','request','permission_used','permission_changed','paused'));
alter table public.company_alerts drop constraint company_alerts_reason_check, add constraint company_alerts_reason_check
 check (reason in ('quota','signed_out','key_refused','disconnected','failed','unsent','stopped','used','changed','team','agent'));

-- What the Engine said of a Company's Pauses, kept. Answers whether it changed anything a person sees.
create function public.keep_agent_pauses(c uuid, read_at double precision, standing jsonb, said jsonb) returns boolean
 language plpgsql security definer set search_path to '' as $$
declare
 kept public.agent_pauses; line jsonb; held public.hermes_agents; main public.hermes_agents; who uuid; done bigint; changed boolean:=false; whole boolean;
begin
 if c is null or read_at is null or jsonb_typeof(standing) is distinct from 'array' or jsonb_typeof(said) is distinct from 'array'
  then raise exception 'pauseInvalid' using errcode='22023'; end if;
 -- Every Member reads the reason, and the Administrators' alert says it: one that looks like a secret is kept nowhere.
 standing:=(select coalesce(jsonb_agg(case when public.secret_like(s->>'reason') then s||'{"reason":""}'::jsonb else s end order by n),'[]'::jsonb)
  from jsonb_array_elements(standing) with ordinality x(s,n));
 -- A press's own read and the worker's can come at once: one after the other.
 perform pg_advisory_xact_lock(hashtextextended('agent_pauses:'||c,0));
 select * into kept from public.agent_pauses p where p.company_id=c;
 select * into main from public.hermes_agents a where a.company_id=c and a.is_default limit 1;
 done:=coalesce(kept.seq,0);
 for line in select l from jsonb_array_elements(said) l order by (l->>'seq')::bigint loop
  whole:=line->>'scope'='team'; held:=null;
  if not whole then select * into held from public.hermes_agents a where a.company_id=c and a.profile=line->>'scope' order by a.is_default desc limit 1; end if;
  who:=(line->>'person')::uuid;
  -- An Agent the main Agent just made is not in the Company's list yet: its line waits for it, and for one removed since it does not.
  if (not whole and held.id is null) or (who is null and main.id is null) then
   exit when (line->>'at')::double precision>extract(epoch from now())-600;
  elsif not exists(select 1 from public.company_log g where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=line->>'id') then
   insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
    values(c,coalesce(who,main.id),case when who is null then 'agent' else public.log_actor_kind(c,who) end,
     case when who is null then main.name else (select name from public.people where id=who) end,
     case when whole then 'company' else 'agent' end,held.id,
     case when whole then 'agents_' else 'agent_' end||case when line->>'act'='lift' then 'resumed' else 'paused' end,
     jsonb_strip_nulls(jsonb_build_object('agent_name',held.name,'act',line->>'id',
      'reason',case when public.secret_like(line->>'reason') then null else nullif(line->>'reason','') end,
      'withheld',case when public.secret_like(line->>'reason') then true end)),
     'hermes_agent_audit',nextval('public.agent_log_ids'),least(to_timestamp((line->>'at')::double precision),now()));
   changed:=true;
  end if;
  done:=(line->>'seq')::bigint;
 end loop;
 if kept.read_at>=keep_agent_pauses.read_at then
  if done>kept.seq then update public.agent_pauses p set seq=done where p.company_id=c; end if;
  return changed;
 end if;
 -- Nothing new: no row is written, nor one made for a Company whose Agents were never paused.
 if coalesce(kept.standing,'[]'::jsonb)=keep_agent_pauses.standing and done=coalesce(kept.seq,0) then return changed; end if;
 insert into public.agent_pauses(company_id,read_at,seq,standing) values(c,keep_agent_pauses.read_at,done,keep_agent_pauses.standing)
  on conflict (company_id) do update set read_at=excluded.read_at,seq=excluded.seq,standing=excluded.standing;
 -- The Administrators are told of a Pause no person pressed, for as long as it stands.
 update public.company_alerts a set ended_at=now() where a.company_id=c and a.kind='paused' and a.ended_at is null
  and not exists(select 1 from jsonb_array_elements(keep_agent_pauses.standing) s where s->>'id'=a.subject and s->>'person' is null);
 insert into public.company_alerts(company_id,kind,subject,reason,names)
  select c,'paused',s->>'id',case when s->>'scope'='team' then 'team' else 'agent' end,
   array_remove(array[main.name,a.name,left(coalesce(nullif(s->>'reason',''),'-'),300)],null)
  from jsonb_array_elements(keep_agent_pauses.standing) s left join public.hermes_agents a on a.company_id=c and a.profile=s->>'scope' and not a.is_default
  where s->>'person' is null and main.id is not null and (s->>'scope'='team' or a.id is not null)
  on conflict (company_id,kind,subject) where ended_at is null do nothing;
 return changed or coalesce(kept.standing,'[]'::jsonb)<>keep_agent_pauses.standing;
end $$;
revoke all on function public.keep_agent_pauses(uuid,double precision,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.keep_agent_pauses(uuid,double precision,jsonb,jsonb) to service_role;

-- What is paused now, for a Member: the whole team's first, then each Agent the reader sees. `by` is null for the main Agent's own.
create function public.company_pauses(c uuid) returns jsonb
 language sql stable security definer set search_path to '' as $$
 select case when public.is_member(c) then coalesce((
  select jsonb_agg(jsonb_build_object('agent',a.id,'name',a.name,'person',s->>'person','by',(select p.name from public.people p where p.id=(s->>'person')::uuid),
    'reason',s->>'reason','at',to_timestamp((s->>'at')::double precision)) order by s->>'scope'<>'team',a.name,a.id)
   from public.agent_pauses k cross join lateral jsonb_array_elements(k.standing) s
   left join lateral (select h.id,h.name from public.hermes_agents h where h.company_id=c and h.profile=s->>'scope' order by h.is_default desc limit 1) a on true
   where k.company_id=c and (s->>'scope'='team' or a.id is not null and public.can_see_agent(c,a.id))),'[]'::jsonb) end;
$$;
revoke all on function public.company_pauses(uuid) from public, anon;
grant execute on function public.company_pauses(uuid) to authenticated;

-- The frame around every page reads it with the page's other reads (lib/company-page-reads).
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
  'pauses',public.company_pauses(c.id),
  'sidebar_view',public.sidebar_view_kept(c.id),
  'waiting',(select coalesce(jsonb_agg(to_jsonb(w)-'n' order by n),'[]'::jsonb) from public.waiting_list(c.id) with ordinality w(kind,id,title,body,asked_by,card_id,conversation_id,created_at,n)),
  'done',(select coalesce(jsonb_agg(jsonb_build_object('kind',i.kind,'id',i.id,'title',i.title,'body',i.body,'asked_by',i.asked_by,
    'card_id',i.card_id,'conversation_id',i.conversation_id,'created_at',i.created_at,'resolved_at',i.resolved_at)
    order by i.resolved_at desc,i.id desc),'[]'::jsonb)
   from public.waiting_items i where i.company_id=c.id and i.person_id=auth.uid() and i.resolved_at is not null
    and i.agent_rule_id is null and i.channel_message_id is null and i.note_id is null
    and i.kind not in ('question','hand','permission')),
  'questions_done',public.agent_questions_done(c.id))
 from public.companies c where c.slug=s;
$$;

-- A mention a rule of a Plan board wrote waits while its Agent is held, and one whose Run was cut starts again after it: the worker
-- reads both here (lib/plan-board-mentions). One a person wrote, or pressed a board's button for, is theirs and goes on.
alter table public.plan_board_mentions add column by_rule boolean not null default false, add column cut_at timestamptz;
comment on column public.plan_board_mentions.by_rule is 'A rule of the board asked it, and no person at that moment (#5938).';
comment on column public.plan_board_mentions.cut_at is 'When a Pause last ended its Run, which starts again once the Pause is lifted (#5938).';
drop function public.plan_board_mention_work(uuid);
create function public.plan_board_mention_work(after uuid default null)
 returns table(id uuid, company_id uuid, agent_id uuid, person_id uuid, board_id uuid, card_id uuid, comment_id uuid, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean, by_rule boolean, held boolean, cut_at timestamptz)
 language sql stable security definer set search_path to '' as $$
 select n.id, n.company_id, n.agent_id, n.person_id, n.board_id, n.card_id, n.comment_id, n.session, n.run, n.input, n.started_at, n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null
   and (n.asked_by_agent is not null
    or exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
     and public.agent_visible_to(n.company_id, n.person_id, n.agent_id))
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on and (o.changed_at is null or n.asked_at>=o.changed_at)),
  n.by_rule,
  -- The main Agent's own Pause of the team leaves it working (gtmworks-plugin/pause.py).
  n.by_rule and exists(select 1 from public.agent_pauses k cross join lateral jsonb_array_elements(k.standing) s
   where k.company_id=n.company_id and (s->>'scope'=a.profile or s->>'scope'='team' and (s->>'person' is not null or a.profile not like 'co-%'))),
  n.cut_at
 from public.plan_board_mentions n join public.hermes_agents a on a.id=n.agent_id
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
revoke all on function public.plan_board_mention_work(uuid) from public, anon, authenticated;
grant execute on function public.plan_board_mention_work(uuid) to service_role;
