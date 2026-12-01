-- #1094 (spec #1089), the cutover (ADR 0023): what archiving a Conversation would stop names only what exists, and the
-- Member guard names none of the switched-off Grants.
--
-- These change here and not in the first step (20270516000000_standing_permission_from_what_exists.sql) because
-- 20270430000001_conversation_record_off_cutover.sql writes conversation_work_stops, and
-- 20270418000001_legacy_role_agents_cutover.sql and 20270426000001_email_invitations_end_cutover.sql write guard_member,
-- all in the same cutover stage: this file is later, so its definitions are the ones an install ends with.
--
-- Both keep their signatures and grants, and the guard refuses exactly what it refused, so the previous release runs
-- against this schema unchanged (ADR 0023). Nothing is dropped.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270516000000_standing_permission_from_what_exists.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- What archiving a Conversation would stop: the Runs its row holds open. The server stops each on its Agent's profile
-- (lib/conversation-session-marks.ts); the Handovers of the old Conversation record are no one's work any more.
create or replace function public.conversation_work_stops(conversation uuid)
returns table(kind text, agent_id uuid, agent_name text)
language sql stable set search_path='' as $$
 select 'run'::text, v.agent_id, v.agent_name from public.conversations v
 where v.id=conversation and cardinality(v.open_runs)>0;
$$;

-- A Member's row: an Owner's is changed by an Owner only, and a person changes nothing of their own but their leaving.
-- The whole row is compared, so the guard names none of the switched-off Grants and still covers them while they stay.
create or replace function public.guard_member()
returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'DELETE' then raise exception 'members must be removed by updating removed_at'; end if;
 if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.person_id <> old.person_id) then raise exception 'membership identity cannot change'; end if;
 if auth.uid() is not null then
  -- A signed-in person's write (the request's role), however it reaches the row: the database's own maintenance is not
  -- a person changing a Member.
  if tg_op = 'UPDATE' and current_setting('role', true) = 'authenticated' and old.removed_at is null and not public.is_company_owner(old.company_id) then
   if old.role = 'owner' and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'ownerChangedByOwnerOnly' using errcode = '42501';
   end if;
   if old.person_id = auth.uid() and to_jsonb(new) - 'removed_at' is distinct from to_jsonb(old) - 'removed_at' then
    raise exception 'ownGrantsUnchangeable' using errcode = '42501';
   end if;
  end if;
  if new.role = 'owner' and (tg_op = 'INSERT' or old.role <> 'owner' or old.removed_at is not null) and not public.can_assign_owner(new.company_id) and not exists(select 1 from public.member_invitations where company_id=new.company_id and role='owner' and claimed_at is null and ended_at is null and lower(email)=lower((select email from auth.users where id=auth.uid()))) then raise exception 'only an owner can assign owner'; end if;
  if tg_op <> 'INSERT' and old.role = 'owner' and old.removed_at is null and (new.role <> 'owner' or new.removed_at is not null) then
   perform pg_advisory_xact_lock(hashtextextended(old.company_id::text,0));
   if (select count(*) from public.members where company_id=old.company_id and role='owner' and removed_at is null) <= 1 then raise exception 'last owner cannot be removed or demoted'; end if;
  end if;
 end if;
 return new;
end $$;
