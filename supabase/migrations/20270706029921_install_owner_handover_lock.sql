-- #2992: the install-owner handover (20270704026850_install_owner_handover.sql) read the recipient's active Administrator
-- memberships without a lock, so a Delete account of theirs at the same moment could commit and leave install_owner naming
-- a closed account. Their memberships are now locked while it runs (for share): Delete account's update of them waits, so
-- if it committed first the membership is no longer active and the handover is refused, and if the handover commits first
-- delete_my_account finds them the install owner and is refused. Same signature, grants and meaning otherwise, so the
-- release an update replaces runs against it unchanged.
create or replace function public.set_install_owner(person uuid) returns uuid
language plpgsql security definer set search_path='' as $function$
begin
 -- An Administrator is an active Administrator of a Company on this install; a closed (deleted) account is no longer one,
 -- since deleting it removed every membership.
 perform 1 from public.members m where m.person_id=person and m.role='owner' and m.removed_at is null for share;
 if person is null or not found then
  raise exception 'installOwnerNotAdministrator' using errcode='42501';
 end if;
 insert into public.install_owner(person_id) values(person) on conflict (singleton) do update set person_id=excluded.person_id;
 return person;
end $function$;
