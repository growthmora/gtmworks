begin;
create extension if not exists pgtap with schema extensions;
select plan(28);
-- #1491: a Conversation branched from one of the person's own is a row of theirs with the same Agent, on the session the
-- Engine made. Only the server asks it, for the Conversation's own person while they may write; asked again it answers the row it wrote; an id or a session another row holds
-- is never taken. RS Learning's Owner (…01), Member (…02) and Viewer (…04).
-- #1694: the worker adopts a branch's Engine copy whose row was never written through branch_conversation_row, with the
-- same rules: one row for one session, the row of the same person and Agent answered, another person's or Agent's row
-- never taken over.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1491000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1491000-0000-0000-0000-000000000001','Ads','Ads',false,'co-10000000000000000000000000000001'),
 ('a1491000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f1491000-0000-0000-0000-000000000002','Design','Design',false,'design-profile');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1491000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1491000-0000-0000-0000-000000000001','Ads','20261205_000000_parent'),
 ('c1491000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1491000-0000-0000-0000-000000000002','Design','20261205_000000_parent2'),
 ('c1491000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a1491000-0000-0000-0000-000000000001','Ads','20261205_000000_viewer');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b9','20261205_000000_viewer')$$,'42501',null,'a signed-in person cannot ask it, so cannot name a session');
reset role;
set local role anon;
select throws_ok($$select public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b5','20261205_000000_anon')$$,'42501',null,'nobody signed out asks it');
reset role;

set local role service_role;
select is(public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b1','20261205_000000_branch'),true,'the server branches the person''s own Conversation');
reset role;
select is((select row(person_id,agent_id,agent_name,hermes_session_id)::text from public.conversations where id='c1491000-0000-0000-0000-0000000000b1'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'a1491000-0000-0000-0000-000000000001'::uuid,'Ads','20261205_000000_branch')::text,'the new row is theirs, with the same Agent, on the Engine''s session');
set local role service_role;
select is(public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b1','20261205_000000_branch'),true,'asked again, it answers the row it wrote');
select is(public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000004','20261205_000000_branch'),false,'an id another row holds is never taken over');
select is(public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b3','20261205_000000_viewer'),false,'a session another row holds is never kept twice');
select throws_ok($$select public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b2','20261205_000000_other')$$,'P0002',null,'another Member cannot branch a Conversation that is not theirs');
select throws_ok($$select public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','c1491000-0000-0000-0000-000000000004','c1491000-0000-0000-0000-0000000000b4','20261205_000000_viewerb')$$,'42501',null,'a Viewer, who may not write, branches nothing');
reset role;
select is((select hermes_session_id from public.conversations where id='c1491000-0000-0000-0000-000000000004'),'20261205_000000_viewer','and that row is left as it was');

-- #1694: the worker's adoption, and the branch press answered after it, go through branch_conversation_row.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000d9','20261205_000000_signed')$$,'42501',null,'a signed-in person cannot adopt an Engine copy either');
reset role;
set local role service_role;
select is(public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000d1','20261205_000000_adopted'),'c1491000-0000-0000-0000-0000000000d1'::uuid,'the server adopts the Engine copy by making its row');
reset role;
select is((select row(person_id,agent_id,agent_name,hermes_session_id)::text from public.conversations where id='c1491000-0000-0000-0000-0000000000d1'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'a1491000-0000-0000-0000-000000000001'::uuid,'Ads','20261205_000000_adopted')::text,'the adopted row is the parent''s person and Agent, on the Engine''s session');
set local role service_role;
select is(public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000d2','20261205_000000_adopted'),'c1491000-0000-0000-0000-0000000000d1'::uuid,'a second pass, or a page asking its branch again, answers the one row');
reset role;
select is((select count(*)::int from public.conversations where company_id='10000000-0000-0000-0000-000000000001' and hermes_session_id='20261205_000000_adopted'),1,'one row for one session');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1491000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1491000-0000-0000-0000-000000000001','Ads','20261205_000000_others'),
 ('c1491000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1491000-0000-0000-0000-000000000002','Design','20261205_000000_otheragent');
set local role service_role;
select is(public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000d3','20261205_000000_others'),null,'a session another person''s row holds is never taken');
select is(public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000d4','20261205_000000_otheragent'),null,'nor one another Agent''s row holds');
select throws_ok($$select public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','c1491000-0000-0000-0000-000000000002','c1491000-0000-0000-0000-0000000000d5','20261205_000000_hidden')$$,'P0002',null,'an Agent the person no longer sees adopts nothing');
select throws_ok($$select public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','c1491000-0000-0000-0000-000000000004','c1491000-0000-0000-0000-0000000000d6','20261205_000000_viewer2')$$,'42501',null,'a Viewer adopts nothing');
-- The worker names the parent by its session, and the row it makes follows the same rules.
select is(public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_parent','20261205_000000_orphan','c1491000-0000-0000-0000-0000000000e1'),'c1491000-0000-0000-0000-0000000000e1'::uuid,'the worker adopts the Engine copy through its parent row');
reset role;
select is((select row(person_id,agent_id,agent_name,hermes_session_id)::text from public.conversations where id='c1491000-0000-0000-0000-0000000000e1'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'a1491000-0000-0000-0000-000000000001'::uuid,'Ads','20261205_000000_orphan')::text,'the adopted row is the parent''s person and Agent, on the Engine''s session');
set local role service_role;
select is(public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_parent','20261205_000000_orphan','c1491000-0000-0000-0000-0000000000e2'),'c1491000-0000-0000-0000-0000000000e1'::uuid,'a second pass makes no second row');
reset role;
select is((select count(*)::int from public.conversations where company_id='10000000-0000-0000-0000-000000000001' and hermes_session_id='20261205_000000_orphan'),1,'one row for one session');
set local role service_role;
select is(public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_parent','20261205_000000_others','c1491000-0000-0000-0000-0000000000e3'),null,'a session another person''s row holds is never taken');
select is(public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_parent','20261205_000000_otheragent','c1491000-0000-0000-0000-0000000000e4'),null,'nor one another Agent''s row holds');
select throws_ok($$select public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_missing','20261205_000000_orphan2','c1491000-0000-0000-0000-0000000000e5')$$,'P0002',null,'a parent no row holds adopts nothing');
select throws_ok($$select public.adopt_branch_conversation('10000000-0000-0000-0000-000000000001','20261205_000000_viewer','20261205_000000_viewchild','c1491000-0000-0000-0000-0000000000e6')$$,'42501',null,'a Viewer''s parent adopts nothing');
reset role;
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
set local role service_role;
select throws_ok($$select public.branch_conversation_row('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','c1491000-0000-0000-0000-000000000002','c1491000-0000-0000-0000-0000000000d7','20261205_000000_removed')$$,'42501',null,'a removed Member adopts nothing');
reset role;
select * from finish();
rollback;
