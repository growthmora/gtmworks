begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
-- #966: an ended email invitation leaves an Auth account behind that nobody ever used: email not confirmed, no password,
-- never signed in, in no Company and with no other identity. An Invite link's create-account step takes that account
-- over instead of refusing the email. Only the server asks, and only such an unused account is ever named; any other
-- account keeps its refusal. Should the claim fail after the takeover, the account is put back without the password.
insert into auth.users(id,email,encrypted_password,email_confirmed_at,last_sign_in_at) values
 ('e9660000-0000-0000-0000-000000000001','shell@example.test','',null,null),
 ('e9660000-0000-0000-0000-000000000002','null-password@example.test',null,null,null),
 ('e9660000-0000-0000-0000-000000000003','has-password@example.test',extensions.crypt('a-password-1',extensions.gen_salt('bf')),null,null),
 ('e9660000-0000-0000-0000-000000000004','confirmed@example.test','',now(),null),
 ('e9660000-0000-0000-0000-000000000005','signed-in@example.test','',null,now()),
 ('e9660000-0000-0000-0000-000000000006','member@example.test','',null,null),
 ('e9660000-0000-0000-0000-000000000007','removed@example.test','',null,null),
 ('e9660000-0000-0000-0000-000000000008','google@example.test','',null,null);
update auth.users set raw_user_meta_data='{}' where id::text like 'e9660000-%';
insert into auth.identities(id,user_id,identity_data,provider,provider_id,created_at,updated_at)
 select gen_random_uuid(),id,jsonb_build_object('sub',id::text,'email',email),'email',id::text,now(),now() from auth.users where id::text like 'e9660000-%';
insert into auth.identities(id,user_id,identity_data,provider,provider_id,created_at,updated_at) values
 (gen_random_uuid(),'e9660000-0000-0000-0000-000000000008','{"sub":"g-966"}','google','g-966',now(),now());
insert into public.people(id,name) values ('e9660000-0000-0000-0000-000000000006','Member'),('e9660000-0000-0000-0000-000000000007','Removed');
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000000001','e9660000-0000-0000-0000-000000000006','viewer');
insert into public.members(company_id,person_id,role,removed_at) values
 ('10000000-0000-0000-0000-000000000003','e9660000-0000-0000-0000-000000000007','viewer',now());

select ok(not has_function_privilege('anon','public.invite_link_unused_account(text)','execute')
 and not has_function_privilege('authenticated','public.invite_link_unused_account(text)','execute')
 and has_function_privilege('service_role','public.invite_link_unused_account(text)','execute'),'only the server asks whether an email''s account is unused');
select ok(not has_function_privilege('anon','public.invite_link_release_account(uuid)','execute')
 and not has_function_privilege('authenticated','public.invite_link_release_account(uuid)','execute')
 and has_function_privilege('service_role','public.invite_link_release_account(uuid)','execute'),'only the server puts a taken-over account back');

select is(public.invite_link_unused_account('shell@example.test'),'e9660000-0000-0000-0000-000000000001'::uuid,'an unconfirmed, password-less, never used account in no Company is named');
select is(public.invite_link_unused_account('  Shell@Example.TEST '),'e9660000-0000-0000-0000-000000000001'::uuid,'whatever case the email is typed in');
select is(public.invite_link_unused_account('null-password@example.test'),'e9660000-0000-0000-0000-000000000002'::uuid,'an account whose password was never set at all is unused too');
select is(public.invite_link_unused_account('has-password@example.test'),null,'an account with a password is not');
select is(public.invite_link_unused_account('confirmed@example.test'),null,'nor one whose email is confirmed');
select is(public.invite_link_unused_account('signed-in@example.test'),null,'nor one that has signed in');
select is(public.invite_link_unused_account('member@example.test'),null,'nor a Member of a Company');
select is(public.invite_link_unused_account('removed@example.test'),null,'nor a removed Member');
select is(public.invite_link_unused_account('google@example.test'),null,'nor one with another identity');
select is(public.invite_link_unused_account('nobody@example.test'),null,'an email with no account names none');

-- The server set a password and confirmed the email, then the claim failed: the account is put back as it was.
update auth.users set encrypted_password=extensions.crypt('typed-password-1',extensions.gen_salt('bf')),email_confirmed_at=now(),
 raw_user_meta_data=raw_user_meta_data||'{"email_verified":true}'
 where id in ('e9660000-0000-0000-0000-000000000001','e9660000-0000-0000-0000-000000000002');
select lives_ok($$select public.invite_link_release_account('e9660000-0000-0000-0000-000000000001')$$,'the server puts the account back');
select is((select row(encrypted_password,email_confirmed_at,raw_user_meta_data)::text from auth.users where id='e9660000-0000-0000-0000-000000000001'),row('',null::timestamptz,'{}'::jsonb)::text,
 'without the typed password, with its email unconfirmed and unverified again');
select lives_ok($$select public.invite_link_release_account('e9660000-0000-0000-0000-000000000002')$$,'an account that had no password at all');
select is((select row(encrypted_password,email_confirmed_at)::text from auth.users where id='e9660000-0000-0000-0000-000000000002'),row('',null::timestamptz)::text,
 'is left with none');
-- A Member's account is never touched by it.
select public.invite_link_release_account('e9660000-0000-0000-0000-000000000006');
update auth.users set encrypted_password='kept' where id='e9660000-0000-0000-0000-000000000006';
select public.invite_link_release_account('e9660000-0000-0000-0000-000000000006');
select is((select encrypted_password from auth.users where id='e9660000-0000-0000-0000-000000000006'),'kept','a Member''s account is never put back');
select * from finish();
rollback;
