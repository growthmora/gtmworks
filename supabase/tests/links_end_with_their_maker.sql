begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #950: a link that lets a person in ends with the standing it was made from. The second Administrator below makes an
-- Invite link and a Guest link, then loses the Role, is removed, or leaves; each open link is cancelled at once, an
-- Invite link's end is in the Company log under who made the change, and another Administrator's links stay open.
create function pg_temp.sec(text) returns text language sql as $$ select encode(extensions.digest($1,'sha256'),'hex') $$;
create function pg_temp.act_as(who uuid) returns void language sql as $$ select set_config('request.jwt.claim.sub',who::text,true) $$;
create function pg_temp.open(kind text) returns bigint language sql as $$ select count(*) from public.company_links l where l.kind=$1 and l.made_by='20000000-0000-0000-0000-000000000002' and l.used_at is null and l.cancelled_at is null $$;
create function pg_temp.made(n text) returns void language plpgsql as $$ begin
 update public.members set role='owner',removed_at=null where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
 perform pg_temp.act_as('20000000-0000-0000-0000-000000000002');
 perform public.make_invite_link('10000000-0000-0000-0000-000000000001','Link '||n,'manager','{}',pg_temp.sec('i'||n));
 perform public.plan_board_guest_link('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','guest'||n||'@example.test',pg_temp.sec('g'||n));
 perform pg_temp.act_as('20000000-0000-0000-0000-000000000001');
end $$;
select pg_temp.act_as('20000000-0000-0000-0000-000000000001');
select public.make_invite_link('10000000-0000-0000-0000-000000000001','Another''s','viewer','{}',pg_temp.sec('other'));

select pg_temp.made('one');
update public.members set role='manager' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
select is(pg_temp.open('invite'),0::bigint,'an Administrator made a Manager: their Invite link ends');
select is(pg_temp.open('guest'),1::bigint,'a Manager may still make a Guest link, so theirs stays');
select is((select count(*) from public.invite_link_open(pg_temp.sec('ione'))),0::bigint,'the page of the ended link is closed');
select throws_ok($$select public.claim_invite_link(pg_temp.sec('ione'),'20000000-0000-0000-0000-000000000005',null,'en')$$,'55000','inviteLinkCancelled','and sending it lets nobody in');
select results_eq($$select actor_id,details->>'label' from public.company_log where action='invite_link_cancelled'$$,
 $$values('20000000-0000-0000-0000-000000000001'::uuid,'Link one')$$,'the log says who ended it');
update public.members set role='viewer' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
select is(pg_temp.open('guest'),0::bigint,'a Viewer may not, so it ends');

select pg_temp.made('two');
set local role authenticated;
select lives_ok($$select public.remove_member('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002')$$,'an Administrator removes the other');
reset role;
select is(pg_temp.open('invite')+pg_temp.open('guest'),0::bigint,'both links of the removed Administrator end');

select pg_temp.made('three');
select pg_temp.act_as('20000000-0000-0000-0000-000000000002');
set local role authenticated;
select lives_ok($$select public.leave_company('10000000-0000-0000-0000-000000000001')$$,'an Administrator leaves');
reset role;
select is(pg_temp.open('invite')+pg_temp.open('guest'),0::bigint,'both links of the one who left end');

select is((select count(*) from public.invite_link_open(pg_temp.sec('other'))),1::bigint,'another Administrator''s link stays open');
select pg_temp.act_as('20000000-0000-0000-0000-000000000001');
update public.members set role='viewer' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select is((select count(*) from public.invite_link_open(pg_temp.sec('other'))),1::bigint,'and a change to anyone else ends no link of theirs');
select * from finish();
rollback;
