-- #954: a password link's page opens only for a link its form could still spend. The claim asks whether the maker may still
-- make it (claim_password_link); the page's own check did not, so a link made by one whose Role changed since, or for a
-- Member made an Administrator, showed its form and refused the password after it was chosen.
create or replace function public.password_link_open(link_hash text) returns table(company text, person_name text, email text, two_step boolean)
 language sql stable security definer set search_path = '' as $$
 select c.name,p.name,u.email::text,exists(select 1 from auth.mfa_factors f where f.user_id=l.person_id and f.status='verified') from public.company_links l
  join public.companies c on c.id=l.company_id
  join public.people p on p.id=l.person_id
  join auth.users u on u.id=l.person_id
  join public.members m on m.company_id=l.company_id and m.person_id=l.person_id and m.removed_at is null
 where l.secret_hash=link_hash and l.kind='password' and l.used_at is null and l.cancelled_at is null and l.ends_at>now()
  and case when l.made_on_server then m.role='owner'
   else not exists(select 1 from public.install_owner o where o.person_id=l.person_id) and public.password_link_allowed(l.made_by,l.person_id) end;
$$;
