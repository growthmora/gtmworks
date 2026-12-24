begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #4564: each act on an Agent's plugin is one Activity log line, under the Administrator who pressed and naming the Agent and the
-- plugin; one switched off by itself is gtmworks's. An Administrator alone writes one, of their own Company's Agent.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-000000004564','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000004564','Faye',false,'ag-e1000000000000000000000000004564');
create function pg_temp.lines() returns setof public.company_log language sql security definer as $$
 select * from public.company_log where agent_id='e1000000-0000-0000-0000-000000004564' and action like 'agent_plugin_%' order by id;
$$;
grant execute on function pg_temp.lines() to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select lives_ok($$select public.log_agent_plugin('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004564',act,'probe-stamp') from unnest(array['installed','off','on','stopped','removed']) act$$,'an Administrator writes each act');
select is((select array_agg(action order by id) from pg_temp.lines()),array['agent_plugin_installed','agent_plugin_off','agent_plugin_on','agent_plugin_stopped','agent_plugin_removed'],'one line each');
select is((select jsonb_build_array(actor_id,actor_kind,subject,details) from pg_temp.lines() where action='agent_plugin_installed'),
 jsonb_build_array('20000000-0000-0000-0000-000000000001','person','agent',jsonb_build_object('plugin','probe-stamp','agent_name','Faye')),'under the person, naming the Agent and the plugin');
select is((select jsonb_build_array(actor_id,actor_kind,actor_name) from pg_temp.lines() where action='agent_plugin_stopped'),jsonb_build_array(null,'system','gtmworks'),'one that did not run was switched off by gtmworks');
select throws_ok($$select public.log_agent_plugin('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004564','installed','{"key":"x"}')$$,'22023','agentPluginInvalid','only a plugin''s name');
select throws_ok($$select public.log_agent_plugin('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004565','installed','probe-stamp')$$,'22023','agentPluginInvalid','only an Agent of the Company');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","role":"authenticated"}',true);
select throws_ok($$select public.log_agent_plugin('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000004564','installed','probe-stamp')$$,'42501','agentPluginNotAllowed','a Manager writes none');
reset role;
select ok(not has_function_privilege('anon','public.log_agent_plugin(uuid,uuid,text,text)','execute'),'nor a visitor');
select ok(not has_function_privilege('service_role','public.log_agent_plugin(uuid,uuid,text,text)','execute'),'and the server writes none without a person');
select * from finish();
rollback;
