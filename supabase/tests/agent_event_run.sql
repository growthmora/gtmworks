begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #4203: an outside system's event that started a Run is one Activity log line under gtmworks, naming the Agent and the
-- webhook it came through and nothing of the event, written by the server alone. RS Learning's Agent Faye.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-000000004203','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000004203','Faye',false,'ag-e1000000000000000000000000004203');
create function pg_temp.lines() returns setof public.company_log language sql security definer as $$
 select * from public.company_log where action='agent_event_run' and agent_id='e1000000-0000-0000-0000-000000004203' order by id;
$$;
grant execute on function pg_temp.lines() to service_role;

set local role service_role;
select lives_ok($$select public.record_agent_event('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004203','new-lead',false)$$,'the server writes the line');
select is((select jsonb_build_array(actor_id,actor_kind,actor_name,subject,agent_id,details) from pg_temp.lines()),
 jsonb_build_array(null,'system','gtmworks','agent','e1000000-0000-0000-0000-000000004203',jsonb_build_object('webhook','new-lead','agent_name','Faye')),
 'under gtmworks, naming the Agent and the webhook');
select public.record_agent_event('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004203','payment',true);
select is((select details from pg_temp.lines() where details->>'webhook'='payment'),jsonb_build_object('webhook','payment','agent_name','Faye','routine',true),'one handed to a Routine says so');
select throws_ok($$select public.record_agent_event('10000000-0000-0000-0000-000000000003','e1000000-0000-0000-0000-000000004203','new-lead',false)$$,
 'P0002','agentEventAgentUnknown','another Company''s Agent is never written into this Company''s log');
select throws_ok($$select public.record_agent_event('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004203','{"name":"Mona"}',false)$$,
 '22023','agentEventInvalid','only a webhook''s name');
reset role;
select ok(not has_function_privilege('authenticated','public.record_agent_event(uuid,uuid,text,boolean)','execute'),'no Member writes the line');
select ok(not has_function_privilege('anon','public.record_agent_event(uuid,uuid,text,boolean)','execute'),'nor a visitor');
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","role":"authenticated"}',true);
select is((select count(*)::int from public.company_log where action='agent_event_run' and agent_id='e1000000-0000-0000-0000-000000004203'),0,'a Member the Agent is hidden from does not read it');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select is((select count(*)::int from public.company_log where action='agent_event_run' and agent_id='e1000000-0000-0000-0000-000000004203'),2,'an Administrator reads it');
select * from finish();
rollback;
