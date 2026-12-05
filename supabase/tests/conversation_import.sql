begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1498: a session imported from Claude Code or Codex becomes its person's own Conversation with the Agent they chose
-- (import_engine_conversation). Only where the Company's Conversations run on the socket, for a Member who may write and
-- sees the Agent; a session another person's Conversation holds is refused to anyone but that person.
-- RS Learning's Owner (…01), Manager (…02) and Viewer (…04).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1498000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1498000-0000-0000-0000-000000000001','Ads','Ads',false,'co-10000000000000000000000000000001');
-- The Manager sees Ads too, so a refusal to them is about whose the session is, not about the Agent.
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1498000-0000-0000-0000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000001','a1498000-0000-0000-0000-000000000001','20261205_000000_aaaaaaaaaaaa')$$,
 '55000',null,'refused while the Company''s Conversations do not run on the socket');
reset role;
update public.companies set conversation_socket=true where id='10000000-0000-0000-0000-000000000001';
set local role authenticated;
select is(public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000001','a1498000-0000-0000-0000-000000000001','20261205_000000_aaaaaaaaaaaa'),
 'c1498000-0000-0000-0000-000000000001'::uuid,'the imported session is a new Conversation');
select is((select row(person_id,agent_id,agent_name,hermes_session_id)::text from public.conversations where id='c1498000-0000-0000-0000-000000000001'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'a1498000-0000-0000-0000-000000000001'::uuid,'Ads','20261205_000000_aaaaaaaaaaaa')::text,'the person''s own, with the Agent they chose, on the Engine''s session');
select is(public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000001','a1498000-0000-0000-0000-000000000001','20261205_000000_aaaaaaaaaaaa'),
 'c1498000-0000-0000-0000-000000000001'::uuid,'the same import asked again answers the same Conversation');
select is(public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000009','a1498000-0000-0000-0000-000000000001','20261205_000000_aaaaaaaaaaaa'),
 'c1498000-0000-0000-0000-000000000001'::uuid,'the Engine''s first import, brought again by its person, is their Conversation');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000002','a1498000-0000-0000-0000-000000000001','20261205_000000_aaaaaaaaaaaa')$$,
 '23505',null,'another person bringing the same session is refused it');
select throws_ok($$select public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000001','a1498000-0000-0000-0000-000000000001','20261205_000000_bbbbbbbbbbbb')$$,
 'P0002',null,'nor takes another person''s Conversation id');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000004','a1498000-0000-0000-0000-000000000001','20261205_000000_cccccccccccc')$$,
 '42501',null,'a Viewer, who may not write, imports nothing');
reset role;
set local role anon;
select throws_ok($$select public.import_engine_conversation('10000000-0000-0000-0000-000000000001','c1498000-0000-0000-0000-000000000005','a1498000-0000-0000-0000-000000000001','20261205_000000_dddddddddddd')$$,
 '42501',null,'nor does anyone signed out');
select * from finish();
rollback;
