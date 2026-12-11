begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #2583: a person deletes their own account: every membership of theirs is removed in one go, the last Administrator of a
-- Company is refused with nothing changed, and a signed-out caller does nothing.
-- The install's owner is refused whatever their Companies say, and nothing of theirs changes.
update public.install_owner set person_id='20000000-0000-0000-0000-000000000005';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select throws_ok($$select public.delete_my_account()$$,'P0001','install owner cannot be removed','the install owner is refused');
reset role;
select is((select count(*)::int from public.members where person_id='20000000-0000-0000-0000-000000000005' and removed_at is null),2,'and their memberships stay');
update public.install_owner set person_id='20000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
update public.people set username='multi_one', bio='In two Companies' where id=auth.uid();
select is((select count(*)::int from public.members where person_id=auth.uid() and removed_at is null),2,'multi is a Member of two Companies');
select lives_ok($$select public.delete_my_account()$$,'a Contributor deletes their account');
reset role;
select is((select count(*)::int from public.members where person_id='20000000-0000-0000-0000-000000000005' and removed_at is null),0,'none of their memberships is active');
select is((select count(*)::int from public.members where person_id='20000000-0000-0000-0000-000000000005' and removed_at is not null),2,'both are kept as removed, as a Member''s removal keeps them');
select is((select username||bio from public.people where id='20000000-0000-0000-0000-000000000005') is null,true,'their username and bio are let go');
select is((select banned_until from auth.users where id='20000000-0000-0000-0000-000000000005')>now()+interval '100 years',true,'their sign-in is closed in the same transaction');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.delete_my_account()$$,'P0001','last owner cannot be removed or demoted','the last Administrator of a Company is refused');
reset role;
select is((select count(*)::int from public.members where person_id='20000000-0000-0000-0000-000000000001' and removed_at is null),3,'and nothing of theirs changed');
select is((select banned_until from auth.users where id='20000000-0000-0000-0000-000000000001') is null,true,'a refusal leaves the sign-in open');
set local role anon;
select throws_ok($$select public.delete_my_account()$$,'42501',null,'a signed-out caller may not call it');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','',true);
select throws_ok($$select public.delete_my_account()$$,'28000','not signed in','a session with no person does nothing');
select * from finish();
rollback;
