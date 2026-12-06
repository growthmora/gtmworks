begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #1491: a Conversation branched from one of the person's own is a row of theirs with the same Agent, on the session the
-- Engine made. Only the server asks it, for the Conversation's own person while they may write, on a Company whose
-- Conversations run on the Engine's socket; asked again it answers the row it wrote; an id or a session another row holds
-- is never taken. RS Learning's Owner (…01), Member (…02) and Viewer (…04).
update public.companies set conversation_socket=true where id='10000000-0000-0000-0000-000000000001';
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1491000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1491000-0000-0000-0000-000000000001','Ads','Ads',false,'co-10000000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1491000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1491000-0000-0000-0000-000000000001','Ads','20261205_000000_parent'),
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
update public.companies set conversation_socket=false where id='10000000-0000-0000-0000-000000000001';
set local role service_role;
select throws_ok($$select public.branch_conversation('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-000000000001','c1491000-0000-0000-0000-0000000000b6','20261205_000000_off')$$,'42501',null,'a Company whose Conversations are not on the socket branches nothing');
reset role;
select is((select hermes_session_id from public.conversations where id='c1491000-0000-0000-0000-000000000004'),'20261205_000000_viewer','and that row is left as it was');
select * from finish();
rollback;
