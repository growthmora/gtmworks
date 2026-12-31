begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #5330: what the main Agent did with a webhook for an Administrator is one Activity log row with that Administrator as its
-- actor, written once by the plugin's own id for it. PQ Learning's Owner (…01) and Manager (…02). The main Agent is this test's own.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b5330000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead',true,'co-10000000000000000000000000000001'),
 ('b5330000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Sales Desk',false,'ag-b5330000000000000000000000000001'),
 ('b5330000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Desk',false,'ag-b5330000000000000000000000000002');

set local role service_role;
select is(public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001','b5330000-0000-0000-0000-000000000001',repeat('p',64),'made','full',extract(epoch from now())),
 true,'a webhook made, with a name of 64 characters, is written');
reset role;
select is((select row(actor_id,actor_kind,actor_name=(select name from public.people where id=actor_id),action,subject,agent_id,details->>'agent_name',details->>'webhook',details->>'detail',source)::text
 from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'act'='0123456789abcdef0123456789a05330'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person',true,'agent_webhook_made','agent','b5330000-0000-0000-0000-000000000001'::uuid,
  'Sales Desk',repeat('p',64),'full','hermes_agent_audit')::text,
 'with the Administrator''s name, the Agent, the webhook''s name and its power');
set local role service_role;
select is(public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001','b5330000-0000-0000-0000-000000000001',repeat('p',64),'made','full',extract(epoch from now())),
 false,'the same act read again writes nothing');
select is(public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001',null,'leads','changed','prompt,to_team_chat',extract(epoch from now())),
 true,'one with no Agent named is the main Agent''s');
reset role;
select is((select agent_id from public.company_log where details->>'act'='1123456789abcdef0123456789a05330'),
 'b5330000-0000-0000-0000-000000000003'::uuid,'under the Company''s main Agent');
set local role service_role;
select throws_ok($$select public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000002','b5330000-0000-0000-0000-000000000001','leads','made','full',extract(epoch from now()))$$,
 '42501','webhookNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001','b5330000-0000-0000-0000-000000000002','leads','made','full',extract(epoch from now()))$$,
 'P0002','webhookAgentUnknown','an Agent of another Company writes nothing');
select throws_ok($$select public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','4123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001','b5330000-0000-0000-0000-000000000001','leads','made','Words of a person',extract(epoch from now()))$$,
 '22023','webhookInvalid','a detail that is not the plugin''s own word writes nothing');
select is(public.record_main_agent_webhook('10000000-0000-0000-0000-000000000001','5123456789abcdef0123456789a05330',
 '20000000-0000-0000-0000-000000000001','b5330000-0000-0000-0000-000000000001','sk-abcdefghijklmnopqrstuvwx','deleted','',extract(epoch from now())),
 true,'an act on one whose name looks like a credential is recorded, as it already happened');
reset role;
select is((select row(details ? 'webhook',(details->>'withheld')::boolean)::text from public.company_log where details->>'act'='5123456789abcdef0123456789a05330'),
 row(false,true)::text,'with the name kept out of the row and marked withheld');
select ok(not has_function_privilege('authenticated','public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
