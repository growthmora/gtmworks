begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #5331: a webhook's secret put into a Vercel project is one Activity log row with the Administrator who asked as its actor, written
-- once by the plugin's own id for it. RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b5331000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead',true,'co-10000000000000000000000000000001'),
 ('b5331000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Sales Desk',false,'ag-b5331000000000000000000000000001'),
 ('b5331000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Desk',false,'ag-b5331000000000000000000000000002');
create function pg_temp.sent(act text, actor uuid, agent uuid, project text, variable text, environments text[]) returns boolean language sql as $$
 select public.record_main_agent_webhook_sent('10000000-0000-0000-0000-000000000001',act,actor,agent,'payments','secret_sent',project,variable,environments,extract(epoch from now())) $$;
grant execute on function pg_temp.sent(text,uuid,uuid,text,text,text[]) to service_role;

set local role service_role;
select is(pg_temp.sent('0123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000001','b5331000-0000-0000-0000-000000000001','shop.site','WEBHOOK_SECRET','{production,preview}'),
 true,'a secret put into a project is written');
reset role;
select is((select row(actor_id,actor_kind,actor_name=(select name from public.people where id=actor_id),action,subject,agent_id,details-'act')::text
 from public.company_log where details->>'act'='0123456789abcdef0123456789a05331'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person',true,'agent_webhook_secret_sent','agent','b5331000-0000-0000-0000-000000000001'::uuid,
  '{"agent_name":"Sales Desk","webhook":"payments","project":"shop.site","variable":"WEBHOOK_SECRET","environments":["production","preview"]}'::jsonb)::text,
 'with the Administrator, the Agent, the webhook, the project, the variable and its environments, and nothing else');
set local role service_role;
select is(pg_temp.sent('0123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000001','b5331000-0000-0000-0000-000000000001','shop.site','WEBHOOK_SECRET','{preview}'),
 false,'the same act read again writes nothing');
select is(pg_temp.sent('1123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000001',null,'acme/site','ghp_abcdefghijklmnopqrstuvwxyz0123456789','{preview}'),
 true,'one with no Agent named is the main Agent''s, a project may have its team, and one with a name like a credential is still recorded');
reset role;
select is((select row(agent_id,details->>'project',details ? 'variable',(details->>'withheld')::boolean)::text from public.company_log where details->>'act'='1123456789abcdef0123456789a05331'),
 row('b5331000-0000-0000-0000-000000000003'::uuid,'acme/site'::text,false,true)::text,'with that name kept out of the row and marked withheld');
set local role service_role;
select throws_ok($$select pg_temp.sent('2123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000002','b5331000-0000-0000-0000-000000000001','site','A','{preview}')$$,
 '42501','webhookNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select pg_temp.sent('3123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000001','b5331000-0000-0000-0000-000000000002','site','A','{preview}')$$,
 'P0002','webhookAgentUnknown','an Agent of another Company writes nothing');
select throws_ok($$select pg_temp.sent('4123456789abcdef0123456789a05331','20000000-0000-0000-0000-000000000001','b5331000-0000-0000-0000-000000000001','site','A','{staging}')$$,
 '22023','webhookInvalid','an environment Vercel does not have writes nothing');
reset role;
select ok(not has_function_privilege('authenticated','public.record_main_agent_webhook_sent(uuid,text,uuid,uuid,text,text,text,text,text[],double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_webhook_sent(uuid,text,uuid,uuid,text,text,text,text,text[],double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
