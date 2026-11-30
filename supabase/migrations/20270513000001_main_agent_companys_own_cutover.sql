-- #1096, the cutover (ADR 0023): the release this one replaced has stopped serving, so the intent that moved the main
-- mark and the replacement a removal of the main Agent named are gone. What stays is one function that removes another
-- Agent: the main Agent is the Company's own and is refused. Nothing is dropped from a table and no row is changed.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270513000000_main_agent_companys_own.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- The previous release's leased change kept its shape until now; the removal it makes is the one function that stays.
drop function public.manage_hermes_agent_leased(uuid,uuid,text,uuid,uuid);
drop function public.manage_hermes_agent(uuid,text,uuid,uuid);

create function public.manage_hermes_agent_leased(c uuid, holder uuid, a uuid) returns void
language plpgsql set search_path='' as $$
begin
 if not public.renew_morning_lease(c,holder) then raise exception 'morningLeaseLost' using errcode='55P03'; end if;
 perform public.manage_hermes_agent(c,a);
end $$;
revoke all on function public.manage_hermes_agent_leased(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.manage_hermes_agent_leased(uuid,uuid,uuid) to authenticated;
