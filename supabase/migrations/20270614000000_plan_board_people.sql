-- #1368 (spec #1365, ADR 0045): the people of each Company the Plan board Add-on shows on a board, their name and their
-- Role there, read through one read-only view in the Add-on's schema (20270613000000_addons.sql). Active Members only (a
-- Guest comes with the gate's ticket of spec #1365). A face is drawn from the name, as gtmworks draws a person's; nothing
-- else of a person (their sign-in, their language, their account) is here. Only the Company the Add-on's transaction
-- names (plan_board.company, set by addons/plan-board/db.mjs for each request) is seen: the database keeps the Companies
-- apart here as it does on the Add-on's own tables, so a query that forgets the Company still reads none of another.
-- gtmworks owns the view, so the Add-on's role cannot change or drop it.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role
 from public.members m join public.people p on p.id=m.person_id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid;
revoke all on plan_board.people from public;
grant select on plan_board.people to plan_board;
