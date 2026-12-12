-- #2685 (vault gtmworks decision 0179): the install's ownership is handed to another Administrator by a command on the
-- server, `gtmworks install-owner --email <address>` (scripts/install-owner.mjs), never from a screen: the install owner
-- is the person who runs the server and also gets each Company's Engine dashboard, its terminal included, so a handover
-- from the web would hand a shell to someone who may not hold the server. The command runs with the service role, as
-- `company password-link` does; no role of the app reaches either function. After it, the former owner's Delete account
-- is no longer refused for being the install owner (delete_my_account refuses only the current one).
create function public.set_install_owner(person uuid) returns uuid
language plpgsql security definer set search_path='' as $function$
begin
 -- An Administrator is an active Administrator of a Company on this install; a closed (deleted) account is no longer one,
 -- since deleting it removed every membership. Their memberships are locked while this runs, so a Delete account of theirs
 -- at the same moment waits: if it committed first, the membership is no longer active and the handover is refused; if
 -- the handover commits first, delete_my_account finds them the install owner and is refused.
 perform 1 from public.members m where m.person_id=person and m.role='owner' and m.removed_at is null for share;
 if person is null or not found then
  raise exception 'installOwnerNotAdministrator' using errcode='42501';
 end if;
 insert into public.install_owner(person_id) values(person) on conflict (singleton) do update set person_id=excluded.person_id;
 return person;
end $function$;
revoke all on function public.set_install_owner(uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_install_owner(uuid) to service_role;

-- Who owns the install now, for the command to say so, whether it handed the install on or refused.
create function public.install_owner_person() returns uuid
language sql stable security definer set search_path='' as $function$
 select person_id from public.install_owner;
$function$;
revoke all on function public.install_owner_person() from public,anon,authenticated,service_role;
grant execute on function public.install_owner_person() to service_role;
