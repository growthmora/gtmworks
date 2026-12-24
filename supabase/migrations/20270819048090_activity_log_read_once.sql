-- #4809: the Activity log is read with its reader's Companies and hidden Agents worked out once, not once a row.
-- The policy asked is_member, can_see_agent and four more functions for each row, and the page counts every row it may
-- show: at 40,000 rows one count took 3.4 s for a Contributor and the page was stopped at the database's 8 s. Each function
-- below stands in a sub-select of its own that names no column, so Postgres calls it once a read; the same count takes
-- 20 ms. Who reads which row is what it was.
create function public.my_companies(as_roles text[] default null) returns uuid[]
language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(company_id),'{}') from public.members
 where person_id=auth.uid() and removed_at is null and (as_roles is null or role::text=any(as_roles));
$$;
comment on function public.my_companies(text[]) is 'The Companies the signed-in person is a Member of now, in one of these Roles when they are given: once a read, for a policy over many rows (#4809).';

-- What can_see_agent refuses, as a list: every Agent of the person's own Companies but the main one, unless they are an
-- Administrator of that Company or were given the Agent.
create function public.agents_hidden_from_me() returns uuid[]
language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(h.id),'{}') from public.hermes_agents h
 where not h.is_default and h.company_id=any(public.my_companies())
  and h.company_id<>all(public.my_companies(array['owner']))
  and not exists(select 1 from public.member_agent_access a where a.company_id=h.company_id and a.person_id=auth.uid() and a.agent_id=h.id);
$$;
comment on function public.agents_hidden_from_me() is 'The Agents of the signed-in person''s Companies that can_see_agent refuses them: once a read, for a policy over many rows (#4809).';
revoke all on function public.my_companies(text[]),public.agents_hidden_from_me() from public,anon;
grant execute on function public.my_companies(text[]),public.agents_hidden_from_me() to authenticated,service_role;

alter policy company_log_read on public.company_log using (
 company_id=any((select public.my_companies())::uuid[])
 and (agent_id is null or agent_id<>all((select public.agents_hidden_from_me())::uuid[]))
 and (actor_id is null or actor_id<>all((select public.agents_hidden_from_me())::uuid[]))
 and (card_agent_id is null or card_agent_id<>all((select public.agents_hidden_from_me())::uuid[]) or actor_id=(select auth.uid()) or details->>'teller'=(select auth.uid())::text)
 and (card_conversation_agent_id is null or card_conversation_agent_id<>all((select public.agents_hidden_from_me())::uuid[]) or actor_id=(select auth.uid()) or details->>'teller'=(select auth.uid())::text)
 and (details->>'channel_id' is null or actor_id=(select auth.uid()) or details->>'teller'=(select auth.uid())::text or company_id=any((select public.my_companies(array['owner']))::uuid[]))
 and (details->>'private' is null or actor_id=(select auth.uid()) or details->>'teller'=(select auth.uid())::text
  or case when details->>'private'='managers' or details->>'private'='true' and source in ('hermes_agent_audit','outside_assistant')
   then company_id=any((select public.my_companies(array['owner','manager']))::uuid[]) else company_id=any((select public.my_companies(array['owner']))::uuid[]) end)
 and (source<>'member_audit' or company_id=any((select public.my_companies(array['owner','manager','contributor']))::uuid[])));
