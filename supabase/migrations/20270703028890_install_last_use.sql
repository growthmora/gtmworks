-- #2889: an automatic update waits for a quiet hour (ADR 0020). The app records when a signed-in person last acted in it
-- (a message, a click that writes, a page opened; an open tab that only polls is not use) on the update row the updater
-- already reads as postgres, so nothing else of the install is read for it. Only the time is kept, never who or what.
alter table public.install_updates add column used_at timestamptz;
-- Any active member of a Company of the install marks the install used. The time moves at most once a minute, so a busy
-- person's requests write the row once a minute, not once each.
create function public.note_install_use() returns void language sql volatile security definer set search_path='' as $$
 update public.install_updates set used_at=now()
  where (used_at is null or used_at < now() - interval '1 minute')
   and exists(select 1 from public.members where person_id=auth.uid() and removed_at is null);
$$;
revoke all on function public.note_install_use() from public, anon, service_role;
grant execute on function public.note_install_use() to authenticated;
