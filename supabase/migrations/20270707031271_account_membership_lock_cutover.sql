-- #3127: the invitation claim takes the person's lock on their auth.users row, as every other write that gives an
-- existing person a membership does since 20270707031270_account_membership_lock.sql: a Delete account of theirs at the
-- same moment waits for the seats it gives and removes them, or the claim reads its ban and is refused. Otherwise it is
-- 20270704026851_claim_invitations_closed_account_cutover.sql's.
--
-- A cutover (ADR 0023) only because 20270704026851 made the claim last: the installer applies every cutover after every
-- other migration, so the claim is remade by a later cutover only (#1152). It takes nothing away the release an update
-- replaces reads.
create or replace function public.claim_invitations() returns void
language plpgsql security definer set search_path to '' as $$
declare inv public.member_invitations; mail text; joined boolean; banned timestamptz;
begin
 -- The person's lock (#3127), read under it: a Delete account of theirs waits for these seats, or this reads its ban.
 select u.banned_until, u.email into banned, mail from auth.users u where u.id=auth.uid() for share;
 if banned>now() then
  raise exception 'account closed' using errcode='42501';
 end if;
 if mail is null then return; end if;
 insert into public.people(id,name) values(auth.uid(),split_part(mail,'@',1)) on conflict(id) do nothing;
 for inv in select * from public.member_invitations where lower(email)=lower(mail) and claimed_at is null and ended_at is null for update loop
  joined := false;
  insert into public.members(company_id,person_id,role,grant_publishing,grant_money_figures,grant_customer_data) values(inv.company_id,auth.uid(),inv.role,inv.grant_publishing,inv.grant_money_figures,inv.grant_customer_data) on conflict (company_id,person_id) do update set role=excluded.role, grant_publishing=excluded.grant_publishing, grant_money_figures=excluded.grant_money_figures, grant_customer_data=excluded.grant_customer_data, removed_at=null where public.members.removed_at is not null
   returning true into joined;
  if joined then
   delete from public.member_agent_access where company_id=inv.company_id and person_id=auth.uid();
   insert into public.member_agent_access(company_id,person_id,agent_id)
    select inv.company_id,auth.uid(),a.agent_id from public.invitation_agent_access a where a.invitation_id=inv.id
    on conflict do nothing;
  end if;
  insert into public.channel_people(channel_id, company_id, person_id, joined_through, added_by)
   select i.channel_id, i.company_id, auth.uid(), coalesce((select max(m.id) from public.channel_messages m where m.channel_id=i.channel_id),0), i.added_by
   from public.channel_invitees i where i.invitation_id=inv.id
   on conflict (channel_id, person_id) do nothing;
  delete from public.channel_invitees where invitation_id=inv.id;
  delete from public.invitation_agent_access where invitation_id=inv.id;
  update public.member_invitations set claimed_at=now() where id=inv.id;
 end loop;
end $$;
