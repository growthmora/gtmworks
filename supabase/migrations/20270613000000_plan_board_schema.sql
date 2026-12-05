-- #1368 (spec #1365, ADR 0045): the Plan board Add-on's own place in gtmworks's database. The Add-on reaches it with its
-- own database role, `plan_board`, which reaches this schema and nothing else of gtmworks's: the Add-on's tables are made
-- here by its own migrations when its container starts (addons/plan-board/migrations, run by addons/plan-board/store.mjs),
-- owned by the role, and the people it needs are read through one read-only view.
--
-- The role logs in with a password only the install gives it (scripts/install.sh, scripts/local-db.sh): this migration
-- makes it unable to log in, so a database whose install has not set the password yet has no way in by this role.
do $$ begin
 if not exists (select 1 from pg_roles where rolname='plan_board') then
  create role plan_board nologin noinherit nocreatedb nocreaterole;
 end if;
end $$;

-- The schema is gtmworks's, so the role can make and own its tables in it but cannot drop what gtmworks puts here: the
-- view of people below.
create schema if not exists plan_board;
revoke all on schema plan_board from public;
grant usage, create on schema plan_board to plan_board;

-- The people of each Company the Add-on shows on a board, their name and their Role there: active Members only (a Guest
-- comes with the gate's ticket of spec #1365). A face is drawn from the name, as gtmworks draws a person's; nothing else
-- of a person (their sign-in, their language, their account) is here. Only the Company the Add-on's transaction names
-- (plan_board.company, set by addons/plan-board/store.mjs for each request) is seen: the database keeps the Companies
-- apart here as it does on the Add-on's own tables, so a query that forgets the Company still reads none of another.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role
 from public.members m join public.people p on p.id=m.person_id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid;
revoke all on plan_board.people from public;
grant select on plan_board.people to plan_board;
