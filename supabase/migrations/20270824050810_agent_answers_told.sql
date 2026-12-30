-- #5081: an Agent's answer told on its person's phone and computer. The person's own switch, kept with them and not with a
-- browser, and whom one answer is told to: asked as it is sent, so a person removed, or from whom the Agent was hidden, since
-- they wrote is told nothing. What an Agent answered, and that it did, is the Engine's and is kept nowhere here.
alter table public.people add column answers_told boolean not null default true;

create function public.set_answers_told(told boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare kept boolean;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 update public.people set answers_told=coalesce(told,answers_told) where id=auth.uid() returning answers_told into kept;
 if not found then raise exception 'person not found'; end if;
 return kept;
end $$;
revoke all on function public.set_answers_told(boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_answers_told(boolean) to authenticated;

-- Null when nothing is to be sent. `talk`: the private Conversation answered in, null for a Team chat; its person and the
-- Company's Administrators may open it (conversations_read). `answers`: whether they may answer the Agent (conversation_can_write).
create function public.agent_answer_browsers(c uuid,p uuid,agent uuid,talk uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('slug',o.slug,'agent',a.name,'answers',m.role<>'viewer','browsers',s.browsers)
 from public.members m join public.people h on h.id=m.person_id join public.companies o on o.id=m.company_id
  join public.hermes_agents a on a.company_id=m.company_id and a.id=agent_answer_browsers.agent
  cross join lateral (select jsonb_agg(jsonb_build_object('person',b.person_id,'endpoint',b.endpoint,'p256dh',b.p256dh,'auth',b.auth,
    'made',(extract(epoch from b.made_at)*1000000)::bigint::text) order by b.endpoint) browsers
   from public.push_subscriptions b where b.company_id=m.company_id and b.person_id=m.person_id) s
 where m.company_id=c and m.person_id=p and m.removed_at is null and h.answers_told and s.browsers is not null
  and public.agent_visible_to(c,p,a.id)
  and (talk is null or exists(select 1 from public.conversations v where v.id=talk and v.company_id=c and (v.person_id=p or m.role='owner')));
$$;
revoke all on function public.agent_answer_browsers(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agent_answer_browsers(uuid,uuid,uuid,uuid) to service_role;
