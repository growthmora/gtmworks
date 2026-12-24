-- #1371: whether a person may make a password link asks about every Company its Member is in, as the link opens them all
-- (#954). A Guest's standing is a place in a Company too, read here as a Member's who is not an Administrator: its maker is
-- an Administrator or a Manager there. The page's own check, the claim and the making of a link all ask this one function.
create or replace function public.password_link_allowed(maker uuid, person uuid) returns boolean
 language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.members t where t.person_id=person and t.removed_at is null)
  and not exists(select 1 from (
   select t.company_id,t.role='owner' as administrator from public.members t where t.person_id=person and t.removed_at is null
   union all
   select g.company_id,false from public.company_guests g where g.person_id=person and g.removed_at is null) place
   where not exists(select 1 from public.members m where m.company_id=place.company_id and m.person_id=maker and m.removed_at is null
    and (m.role='owner' or (m.role='manager' and not place.administrator))));
$$;
