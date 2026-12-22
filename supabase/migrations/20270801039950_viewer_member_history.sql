-- #3995: a Viewer reads no Member change history. The Members change log (member_audit) and its mirror in the
-- Company's Activity log (company_log, source member_audit) are for Contributors, Managers and Administrators; a Viewer
-- keeps every other row of the log as before. Both rules live in row-level security, so the page, the Activity log and
-- every other reader of these tables get the same answer.
create function public.can_read_member_history(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.members where company_id=c and person_id=auth.uid() and removed_at is null and role in ('owner','manager','contributor'));
$$;
alter function public.can_read_member_history(uuid) owner to postgres;
revoke all on function public.can_read_member_history(uuid) from public,anon,service_role;
grant execute on function public.can_read_member_history(uuid) to authenticated;

alter policy audit_read on public.member_audit using (
 public.is_member(company_id) and public.can_read_member_history(company_id) and public.can_see_agent(company_id, agent_id));

alter policy company_log_read on public.company_log using (
 public.is_member(company_id) and public.can_see_agent(company_id, agent_id) and public.can_see_agent(company_id, actor_id)
 and (card_agent_id is null or public.can_see_agent(company_id, card_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
 and (card_conversation_agent_id is null or public.can_see_agent(company_id, card_conversation_agent_id) or actor_id=auth.uid() or details->>'teller'=auth.uid()::text)
 and (details->>'channel_id' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text or public.is_company_owner(company_id))
 and (details->>'private' is null or actor_id=auth.uid() or details->>'teller'=auth.uid()::text
  or case when details->>'private'='owners' then public.is_company_owner(company_id) else public.can_manage_company(company_id) end)
 and (source <> 'member_audit' or public.can_read_member_history(company_id)));
