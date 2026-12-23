-- #950: a link that lets a person in ends with the standing it was made from. An Invite link is an Administrator's to
-- make, and a Guest link a Member's who may write; one still unused is cancelled when its maker is removed, leaves,
-- deletes their account or is given a Role that may not make it. An Invite link's end is written in the Company log, so
-- its other Administrators see it and make a new one for whoever still waits. A password link already asks this as it is
-- used (claim_password_link).
create function public.end_links_with_maker() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ended public.company_links;
begin
 -- Asked here and not on the trigger, which would tie it to the column and bar a later change of its type.
 if new.role is not distinct from old.role and new.removed_at is not distinct from old.removed_at then return null; end if;
 for ended in update public.company_links l set cancelled_at = now()
  where l.company_id = new.company_id and l.made_by = new.person_id and l.used_at is null and l.cancelled_at is null and l.ends_at > now()
   and ((l.kind = 'invite' and (new.removed_at is not null or new.role <> 'owner'))
     or (l.kind = 'guest' and (new.removed_at is not null or new.role = 'viewer')))
  returning l.* loop
  if ended.kind = 'invite' then
   insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
    values(ended.company_id,auth.uid(),public.log_actor_kind(ended.company_id,auth.uid()),(select name from public.people where id=auth.uid()),'member','invite_link_cancelled',
     jsonb_build_object('label',ended.label,'role',ended.role,'private','managers'),'company_links',nextval('public.company_link_log_seq'),now());
  end if;
 end loop;
 return null;
end $$;
revoke all on function public.end_links_with_maker() from public, anon, authenticated, service_role;
create trigger member_ends_links after update on public.members for each row
 execute function public.end_links_with_maker();

-- The links whose maker's standing ended before this.
update public.company_links l set cancelled_at = now()
 where l.kind in ('invite','guest') and l.made_by is not null and l.used_at is null and l.cancelled_at is null and l.ends_at > now()
  and not exists(select 1 from public.members m where m.company_id = l.company_id and m.person_id = l.made_by and m.removed_at is null
   and (m.role = 'owner' or (l.kind = 'guest' and m.role <> 'viewer')));
