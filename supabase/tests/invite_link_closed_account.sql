begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- #2992: an access token issued before a person deleted their account (#2583) stays valid for its short life, so the
-- join route (app/join/submit/route.ts, mode=signin) could still name a deleted (banned) account. The Invite or Guest
-- link's claim refuses a closed account, as claim_invitations does since #2685, and the link stays unused.
insert into auth.users(id,email,banned_until) values
 ('a2992000-0000-0000-0000-000000000001','closed@example.test','infinity'),
 ('a2992000-0000-0000-0000-000000000002','reopened@example.test',now()-interval '1 day');
insert into public.company_links(company_id,kind,secret_hash,label,role,ends_at) values
 ('10000000-0000-0000-0000-000000000001','invite',repeat('c1',32),'Closed','contributor',now()+interval '7 days');
insert into public.company_links(company_id,kind,secret_hash,label,ends_at) values
 ('10000000-0000-0000-0000-000000000001','guest',repeat('c2',32),'closed@example.test',now()+interval '7 days');

set local role service_role;
select throws_ok($$select public.claim_invite_link(repeat('c1',32),'a2992000-0000-0000-0000-000000000001',null,'en')$$,
 '42501','accountClosed','a deleted (banned) account cannot claim an Invite link');
select throws_ok($$select public.claim_invite_link(repeat('c2',32),'a2992000-0000-0000-0000-000000000001',null,'en')$$,
 '42501','accountClosed','nor a Guest link');
reset role;
select is((select count(*)::int from public.members where person_id='a2992000-0000-0000-0000-000000000001'),0,'and takes no seat');
select is((select count(*)::int from public.company_guests where person_id='a2992000-0000-0000-0000-000000000001'),0,'and no Guest standing');
select is((select count(*)::int from public.company_links where secret_hash in (repeat('c1',32),repeat('c2',32)) and used_at is null),2,'both links stay unused');

-- A ban that has ended is no closed account.
set local role service_role;
select lives_ok($$select public.claim_invite_link(repeat('c1',32),'a2992000-0000-0000-0000-000000000002',null,'en')$$,
 'an account whose ban ended joins by the link');
reset role;
select * from finish();
rollback;
