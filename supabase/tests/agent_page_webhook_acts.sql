begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #5335: a webhook an Administrator adds, switches or deletes on an Agent's page is one Activity log row with that Administrator
-- as its actor. RS Learning: 1 Owner, 2 Manager. The Agents are this test's own.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b5335000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Sales Desk',false,'ag-b5335000000000000000000000000001'),
 ('b5335000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Desk',false,'ag-b5335000000000000000000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001',did,'new-lead',change::uuid)
 from (values (1,'made','75335000-0000-0000-0000-000000000001'),(2,'switched_off','75335000-0000-0000-0000-000000000002'),(3,'switched_on','75335000-0000-0000-0000-000000000003'),
  (4,'deleted','75335000-0000-0000-0000-000000000004')) as acts(n,did,change) order by n$$,'an Administrator''s four acts are written');
select lives_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001','made','new-lead','75335000-0000-0000-0000-000000000001')$$,
 'a write tried again after a lost answer is taken');
reset role;
select is((select jsonb_agg(jsonb_build_array(actor_id,actor_kind,actor_name=(select name from public.people where id=actor_id),subject,action,details,source) order by id) from public.company_log
  where agent_id='b5335000-0000-0000-0000-000000000001'),
 (select jsonb_agg(jsonb_build_array('20000000-0000-0000-0000-000000000001','person',true,'agent',act,
   jsonb_build_object('agent_name','Sales Desk','webhook','new-lead','change','75335000-0000-0000-0000-00000000000'||n),'hermes_agent_audit') order by n)
  from (values (1,'agent_webhook_made'),(2,'agent_webhook_switched_off'),(3,'agent_webhook_switched_on'),(4,'agent_webhook_deleted')) as want(n,act)),
 'each act is one row, with the Administrator, the Agent and the webhook''s name, and nothing else');
set local role authenticated;
select lives_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001','deleted','sk-abcdefghijklmnopqrstuvwx','75335000-0000-0000-0000-000000000005')$$,
 'an act on one whose name looks like a credential is recorded, as it already happened');
reset role;
select is((select row(details ? 'webhook',(details->>'withheld')::boolean)::text from public.company_log where details->>'change'='75335000-0000-0000-0000-000000000005'),
 row(false,true)::text,'with the name kept out of the row and marked withheld');
set local role authenticated;
select throws_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001','secret_copied','new-lead','75335000-0000-0000-0000-000000000006')$$,
 '22023','webhookInvalid','an act the page does not do writes nothing');
select throws_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001','made','Words of a person','75335000-0000-0000-0000-000000000006')$$,
 '22023','webhookInvalid','nor does a name no webhook can have');
select throws_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000002','made','new-lead','75335000-0000-0000-0000-000000000006')$$,
 'P0002','webhookAgentUnknown','nor does an Agent of another Company');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.log_webhook_change('10000000-0000-0000-0000-000000000001','b5335000-0000-0000-0000-000000000001','made','new-lead','75335000-0000-0000-0000-000000000006')$$,
 '42501','webhookNotAllowed','a Manager is refused');
reset role;
select is((select count(*)::int from public.company_log where details->>'change'='75335000-0000-0000-0000-000000000006'),0,'and none of the refused is in the log');
select ok(not has_function_privilege('anon','public.log_webhook_change(uuid,uuid,text,text,uuid)','execute'),'nobody signed out writes one');
select * from finish();
rollback;
