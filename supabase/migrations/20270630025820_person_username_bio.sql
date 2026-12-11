-- #2582 (part of #2457, parent #2362): a person's username and bio, gtmworks's own account facts on public.people (Omar,
-- 2026-12-11). The Plan board's About form saves them through a gtmworks account route (app/api/profile/route.ts); the
-- Plan board's own schema keeps none. A username is lowercase letters, numbers and underscores, 1 to 30 of them, and unique
-- in the install; a bio is up to 500 characters. Null in both for a person who has set none.
alter table public.people
 add column username text constraint people_username_check check (username ~ '^[a-z0-9_]{1,30}$'),
 add column bio text constraint people_bio_check check (char_length(bio) between 1 and 500);
create unique index people_username_key on public.people (username);

-- A person edits their own row, and only these two columns: a name, language or theme is still changed by its own
-- function (set_language, set_theme), so the one column-level grant is all a direct update can reach. A signed-out
-- caller (anon) changes nothing.
revoke update on public.people from anon, authenticated;
grant update (username, bio) on public.people to authenticated;
create policy person_edit_own on public.people for update to authenticated
 using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- The Plan board's read-only view of people (20270619013960_plan_board_email.sql), with the two new columns after the rest,
-- so its Profile and Visibility page reads them. Still only the Company the Add-on's transaction names.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role, lower(u.email) as email, null::timestamptz as guest_since, p.language, p.username, p.bio
 from public.members m join public.people p on p.id=m.person_id left join auth.users u on u.id=p.id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
 union all
 select g.company_id, p.id, p.name, 'guest', lower(u.email), g.added_at, p.language, p.username, p.bio
 from public.company_guests g join public.people p on p.id=g.person_id left join auth.users u on u.id=p.id
 where g.removed_at is null and g.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
  and not exists(select 1 from public.members m where m.company_id=g.company_id and m.person_id=g.person_id and m.removed_at is null);
