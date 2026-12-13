begin;
create extension if not exists pgtap with schema extensions;
select plan(18);
-- #2685: the server's command (the service role) hands the install to another Administrator and refuses anyone else; the
-- former owner can then delete their account; a deleted (banned) account cannot claim an invitation open for its email.
-- In the seed Omar (…0001) owns the install and is the only Administrator of every Company; Manager (…0002) is made an
-- Administrator of each, so Omar is no Company's last Administrator either.
update public.members set role='owner' where person_id='20000000-0000-0000-0000-000000000002';
insert into public.members(company_id,person_id,role) select c.id,'20000000-0000-0000-0000-000000000002','owner' from public.companies c
 where not exists(select 1 from public.members m where m.company_id=c.id and m.person_id='20000000-0000-0000-0000-000000000002');

set local role service_role;
select is(public.install_owner_person(),'20000000-0000-0000-0000-000000000001'::uuid,'the server reads who owns the install');
select throws_ok($$select public.set_install_owner('20000000-0000-0000-0000-000000000005')$$,'42501','installOwnerNotAdministrator','a Member who is no Administrator is refused');
select throws_ok($$select public.set_install_owner(null)$$,'42501','installOwnerNotAdministrator','no Person is refused');
select is(public.install_owner_person(),'20000000-0000-0000-0000-000000000001'::uuid,'and a refusal leaves the owner as it was');
reset role;
-- An Administrator removed from every Company is no Administrator any more.
update public.members set removed_at=now() where person_id='20000000-0000-0000-0000-000000000004';
insert into public.members(company_id,person_id,role,removed_at) values ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000004','owner',now())
 on conflict (company_id,person_id) do update set role='owner', removed_at=now();
set local role service_role;
select throws_ok($$select public.set_install_owner('20000000-0000-0000-0000-000000000004')$$,'42501','installOwnerNotAdministrator','a removed Administrator is refused');
reset role;
-- #2992: a recipient whose Delete account committed is no Administrator any more. The handover locks the recipient's
-- active Administrator memberships (for share), so a Delete account of theirs at the same moment waits for it: if the
-- deletion commits first the handover is refused, and if the handover commits first delete_my_account refuses them.
update public.members set role='owner' where person_id='20000000-0000-0000-0000-000000000003';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.delete_my_account()$$,'an Administrator who is no Company''s last deletes their account');
reset role;
set local role service_role;
select throws_ok($$select public.set_install_owner('20000000-0000-0000-0000-000000000003')$$,'42501','installOwnerNotAdministrator','a recipient whose Delete account committed is refused');
reset role;
-- #3127: a closed (banned) account is refused even while it still holds an active Owner membership, as a Company add
-- that raced its Delete account could once leave it.
select set_config('request.jwt.claim.sub','',true);
update public.members set role='owner', removed_at=null where person_id='20000000-0000-0000-0000-000000000005';
update auth.users set banned_until='2999-12-31 00:00:00+00' where id='20000000-0000-0000-0000-000000000005';
set local role service_role;
select throws_ok($$select public.set_install_owner('20000000-0000-0000-0000-000000000005')$$,'42501','installOwnerNotAdministrator','a closed account that still holds an active Owner membership is refused');
reset role;
select ok(pg_get_functiondef('public.set_install_owner(uuid)'::regprocedure) ~ 'removed_at is null\s+for share','the handover locks the recipient''s active Administrator memberships against Delete account');
set local role service_role;
select is(public.set_install_owner('20000000-0000-0000-0000-000000000002'),'20000000-0000-0000-0000-000000000002'::uuid,'another Administrator is handed the install');
select is(public.install_owner_person(),'20000000-0000-0000-0000-000000000002'::uuid,'and owns it now');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select ok(public.is_install_owner(),'the new owner is the install owner (Update now, Backup, the Engine dashboard)');
select throws_ok($$select public.set_install_owner(auth.uid())$$,'42501',null,'no signed-in person hands the install on from the app');
select throws_ok($$select public.delete_my_account()$$,'P0001','install owner cannot be removed','the new owner is now the one refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(not public.is_install_owner(),'the former owner is not the install owner any more');
select lives_ok($$select public.delete_my_account()$$,'the former owner deletes their account');
reset role;

-- An invitation open for the deleted account's email, as one an Administrator could still have sent.
insert into public.member_invitations(company_id,email,role) values ('10000000-0000-0000-0000-000000000001','omar@example.com','contributor');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.claim_invitations()$$,'42501','account closed','a deleted (banned) account cannot claim an invitation');
reset role;
select is((select count(*)::int from public.members where person_id='20000000-0000-0000-0000-000000000001' and removed_at is null),0,'and takes no seat');
select * from finish();
rollback;
