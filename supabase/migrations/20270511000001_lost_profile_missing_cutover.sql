-- #1058, the cutover (ADR 0023): the release this one replaced has stopped serving, so the record of which Agent keeps a
-- Company's profile is read by nothing. The table stays with its rows (ADR 0036 item 6); the one function that read it
-- now names the Agent on the Company's own profile from the Engine's own rule, as its fallback did. Nothing is dropped and
-- no row is deleted.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270511000000_lost_profile_missing.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

create or replace function public.company_profile_keeper(c uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select public.company_profile_agent(c);
$$;
revoke all on function public.company_profile_keeper(uuid) from public,anon,authenticated,service_role;
