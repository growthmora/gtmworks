-- #1396: the Plan board's email (spec #1365 stories 90, 97 and 98). Its notifications are sent by email in each person's
-- own language, with links to the Company's own address of the Plan board, so the Add-on's role reads a person's
-- language beside their name, and the Company's address (its slug), of the Company its transaction is in alone, as it
-- reads its people. Nothing else of a person or a Company.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role, lower(u.email) as email, null::timestamptz as guest_since, p.language
 from public.members m join public.people p on p.id=m.person_id left join auth.users u on u.id=p.id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
 union all
 select g.company_id, p.id, p.name, 'guest', lower(u.email), g.added_at, p.language
 from public.company_guests g join public.people p on p.id=g.person_id left join auth.users u on u.id=p.id
 where g.removed_at is null and g.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
  and not exists(select 1 from public.members m where m.company_id=g.company_id and m.person_id=g.person_id and m.removed_at is null);
revoke all on plan_board.people from public;
grant select on plan_board.people to plan_board;

create view plan_board.company_address with (security_barrier) as
 select c.id as company_id, c.slug
 from public.companies c
 where c.id=nullif(current_setting('plan_board.company',true),'')::uuid;
revoke all on plan_board.company_address from public;
grant select on plan_board.company_address to plan_board;
