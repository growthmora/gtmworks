-- #917 (decision 0156): Update now and the update it reads are the install owner's alone. An update restarts every
-- Company's Engine, so an Administrator of one Company no longer asks for one; the account first-run made with the
-- server's setup code is the one who installs and updates the install (GLOSSARY: Install owner, #915). The signatures
-- stay as they are, so the release before this one runs against the migration: it may still offer the button to an
-- Administrator of any Company, and the database refuses their request with the same updateNotAllowed.
--
-- The install owner's switches (`gtmworks update-button`, `gtmworks auto-update`) and the updater's results are unchanged:
-- only the updater, as postgres, writes them (ADR 0020).
create or replace function public.install_update() returns json language sql stable security definer set search_path='' as $$
 select case when public.is_install_owner() then
  (select json_build_object('button',coalesce(u.button,true),'state',coalesce(u.state,'idle'),'version',u.version,'changedAt',u.changed_at)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;

-- The install owner asks for an update while the button is on; asking again while one is waiting or running changes
-- nothing. For an hour after a failed update a new request is refused: each failure that ran migrations puts the backup
-- back, and clicking again should not repeat that cycle while the same release is still the newest.
-- Nothing of the request but its time and its asker is kept: the updater never reads a version from here.
create or replace function public.request_install_update() returns text language plpgsql security definer set search_path='' as $$
declare now_state text;
begin
 if not public.is_install_owner() then
  raise exception 'updateNotAllowed' using errcode='42501';
 end if;
 insert into public.install_updates default values on conflict do nothing;
 if not (select button from public.install_updates) then raise exception 'updateButtonOff' using errcode='42501'; end if;
 if exists(select 1 from public.install_updates where state='failed' and changed_at > now() - interval '1 hour') then
  raise exception 'updateFailedRecently' using errcode='42501';
 end if;
 update public.install_updates set state='requested', requested_by=auth.uid(), changed_at=now()
  where state not in ('requested','updating');
 select state into now_state from public.install_updates;
 return now_state;
end $$;
