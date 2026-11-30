-- #1091, the cutover (ADR 0023): the release this one replaced has stopped serving, so the triggers that gave a new
-- Company a general Channel, an Owner approval step and the old board's stages and labels, a new Member a Channel read
-- and an invitation a Channel note go, with the five functions they ran. Removing an Agent keeps its name beside its face
-- and no longer deletes its Handovers. The rows stay where they are; nothing is dropped but these five functions.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270513000000_new_company_member_nothing.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

drop trigger if exists companies_general_channel on public.companies;
drop trigger if exists company_approval_defaults on public.companies;
drop trigger if exists company_work_defaults on public.companies;
drop trigger if exists members_general_read on public.members;
drop trigger if exists member_invitations_note_insert on public.member_invitations;
drop trigger if exists member_invitations_note_reopen on public.member_invitations;

drop function if exists public.add_general_channel();
drop function if exists public.approval_defaults();
drop function if exists public.work_defaults();
drop function if exists public.note_member_invitation();
drop function if exists public.start_general_read();

-- A removed Agent keeps its name beside its face for history, and its Handovers stay with the records that hold them
-- (#1031): nothing here deletes a row of a switched-off table.
create or replace function public.keep_removed_agent() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
 update public.agent_looks set kept_name=old.name where agent_id=old.id and company_id=old.company_id;
 return old;
end $$;
