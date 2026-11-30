begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
set local session_replication_role=replica;
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a2000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f2000000-0000-0000-0000-000000000001','Lead','General',true,'default'),
 ('a2000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f2000000-0000-0000-0000-000000000002','Ads','Ads',false,'default'),
 ('a2000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','f2000000-0000-0000-0000-000000000003','Lead','General',true,'default');
set local session_replication_role=origin;
insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a2000000-0000-0000-0000-000000000002');
-- #883: a Conversation's open Run is the one its row holds, begun with its last message; Aleem's Lead's row has no
-- message stamped, so its Run began when the row was made.
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,open_runs,last_message_at) values
 ('c2000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002','Ads',array['details-run-1'],'2026-06-12T09:00:00Z'),
 ('c2000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a2000000-0000-0000-0000-000000000002','Ads',array['details-run-2'],'2026-06-12T10:00:00Z'),
 ('c2000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000005','a2000000-0000-0000-0000-000000000003','Lead',array['details-run-3'],'-infinity');
insert into public.work_cards(company_id,stage_id,title,agent_id)
 select company_id,id,'Ads card','a2000000-0000-0000-0000-000000000002' from public.work_stages where company_id='10000000-0000-0000-0000-000000000001' order by position limit 1;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select started_at,my_conversation from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002')$$,
 $$values ('2026-06-12T10:00:00Z'::timestamptz,null::uuid)$$,'the newest open run is another person''s: when it started, and not which Conversation');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select results_eq($$select started_at,my_conversation from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002')$$,
 $$values ('2026-06-12T10:00:00Z'::timestamptz,'c2000000-0000-0000-0000-000000000002'::uuid)$$,'its own person learns which Conversation');
select is((select count(*)::int from public.work_cards where agent_id='a2000000-0000-0000-0000-000000000002'),1,'a Member reads the Agent''s Card');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is_empty($$select * from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002')$$,'an Agent hidden from the Viewer says nothing of its runs');
select is_empty($$select * from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000001')$$,'the main Agent with no open run is not working');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select results_eq($$select started_at from public.agent_open_run('10000000-0000-0000-0000-000000000003','a2000000-0000-0000-0000-000000000003')$$,$$values (now())$$,
 'Aleem''s Lead works for its Member, since its row was made when no message is stamped');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is_empty($$select * from public.agent_open_run('10000000-0000-0000-0000-000000000003','a2000000-0000-0000-0000-000000000003')$$,'someone outside the Company learns nothing');
select set_config('request.jwt.claim.sub','',true);
select is_empty($$select * from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002')$$,'nor does a caller with no session');

reset role;
update public.conversations set open_runs='{}' where id='c2000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select started_at,my_conversation from public.agent_open_run('10000000-0000-0000-0000-000000000001','a2000000-0000-0000-0000-000000000002')$$,
 $$values ('2026-06-12T09:00:00Z'::timestamptz,'c2000000-0000-0000-0000-000000000001'::uuid)$$,'a Run whose end its row has seen is no longer open');

reset role;
select throws_ok($$insert into public.work_cards(company_id,stage_id,title,agent_id) select company_id,id,'Elsewhere','a2000000-0000-0000-0000-000000000003' from public.work_stages where company_id='10000000-0000-0000-0000-000000000001' order by position limit 1$$,
 '23503',null,'a Card cannot take another Company''s Agent');
delete from public.hermes_agents where id='a2000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.work_cards where title='Ads card' and agent_id is null and company_id='10000000-0000-0000-0000-000000000001'),1,'removing the Agent keeps its Card, with no Agent');
select is((select count(*)::int from public.work_cards where title='Ads card'),1,'and only that Card');
select * from finish();
rollback;
