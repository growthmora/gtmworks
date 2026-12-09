-- #2134: when an Outside assistant last acted for a person (ADR 0051). The grant and the client stay in Supabase Auth's
-- own schema; this row only answers the account page's "last used", and Revoke clears it so a new grant starts fresh.
-- The connection is the person's across every Company, so this row is person-scoped, not company-scoped: it is on
-- supabase/shared-tables.txt beside `people`.
create table public.outside_assistant_uses (
 person_id uuid not null references public.people(id) on delete cascade,
 client_id uuid not null,
 last_used_at timestamptz not null default now(),
 primary key (person_id,client_id)
);
alter table public.outside_assistant_uses enable row level security;
-- A person reads and marks only their own assistants: /mcp writes as them, with their token's own database client.
create policy outside_assistant_uses_own on public.outside_assistant_uses for all to authenticated
 using (person_id=auth.uid()) with check (person_id=auth.uid());
revoke all on public.outside_assistant_uses from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.outside_assistant_uses to authenticated;
