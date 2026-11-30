-- #1091, the cutover (ADR 0023): the release this one replaced has stopped serving, so the trigger functions that gave a
-- new Company a general Channel, an Owner approval step and the old board's stages and labels, a new Member a Channel
-- read and an invitation a Channel note are run by no trigger and called by no product code. Their rows stay where they
-- are; nothing is dropped but these five functions.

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

drop function if exists public.add_general_channel();
drop function if exists public.approval_defaults();
drop function if exists public.work_defaults();
drop function if exists public.note_member_invitation();
drop function if exists public.start_general_read();
