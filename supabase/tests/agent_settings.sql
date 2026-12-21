begin;
create extension if not exists pgtap with schema extensions;
select plan(37);
-- #161: an Agent's page saves its About on the Agent's own Engine profile; the database checks the save before the
-- Engine is written and logs one row of the Company log with who, the Agent, the field and the old and new values.
-- RS Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; Aleem (…0003) is another Company.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-0000000000b1','Probe',false,'ab-probe'),
 ('e1000000-0000-0000-0000-0000000000b3','10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-0000000000b3','Elsewhere',false,'ab-elsewhere');
-- Probe is shown to the Manager, the Contributor and the Viewer (#15); the Owner sees every Agent.
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001',('20000000-0000-0000-0000-00000000000'||n)::uuid,'e1000000-0000-0000-0000-0000000000b1' from generate_series(2,4) n;
create function pg_temp.setting_rows() returns bigint language sql security definer as $$
 select count(*) from public.company_log where action='agent_setting_changed';
$$;
grant execute on function pg_temp.setting_rows() to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.check_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1')$$,'the Owner may change an Agent of the Company');
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,null);
select is((select jsonb_build_array(actor_id,actor_kind,subject,agent_id,action,details) from public.company_log where action='agent_setting_changed' order by id desc limit 1),
 jsonb_build_array('20000000-0000-0000-0000-000000000001','person','agent','e1000000-0000-0000-0000-0000000000b1','agent_setting_changed',
  jsonb_build_object('agent_name','Probe','field','about')),'About writes one row: who, the Agent and the field, with no text');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.check_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1')$$,'a Manager may too');
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,null);
select is((select actor_id from public.company_log where action='agent_setting_changed' order by id desc limit 1),'20000000-0000-0000-0000-000000000002'::uuid,'the row names the Manager');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','instructions','before','after')$$,'22023','agentSettingInvalid','a Manager names no field but About and Voice, and keeps no text of its own');
-- #1470: archiving the Agent's idle Conversations is the one field with a value before and after: off, or the days.
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','off','7');
select is((select details from public.company_log where action='agent_setting_changed' order by id desc limit 1),
 jsonb_build_object('agent_name','Probe','field','archive','old','off','new','7'),'archiving keeps Off or the days, before and after');
select lives_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','0.5','off')$$,'the days before may be a fraction the Engine held');
select lives_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','off','0.5')$$,'12 hours is logged as the half day (#3912)');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','off','1.5')$$,'22023','agentSettingInvalid','no fraction but the half day');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','7','0')$$,'22023','agentSettingInvalid','no day count below one');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','off','seven days')$$,'22023','agentSettingInvalid','and no text of its own');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null,null)$$,'22023','agentSettingInvalid','nor a row without its values');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1')$$,'42501','agentSettingNotAllowed','a Contributor may not');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,null)$$,'42501','agentSettingNotAllowed','nor a Viewer');
select is(pg_temp.setting_rows(),5::bigint,'refused changes write no row');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.check_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b3')$$,'42501','agentSettingNotAllowed','an Agent of another Company is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000003','e1000000-0000-0000-0000-0000000000b3','about',null,null)$$,'42501','agentSettingNotAllowed','and a Manager of one Company changes nothing in another');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','About',null,null)$$,'22023','agentSettingInvalid','a field name this version has no words for is never logged');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',repeat('x',501),null)$$,'22023','agentSettingInvalid','nor any value of its own');
-- #1545: About and Voice keep a digest of what the Engine holds (never the text), a completed archive row may name no
-- value before it when none was logged, and the newest value one setting logged and the row it still owes are what a
-- save reads back.
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,repeat('a',64));
select is((select details from public.company_log where action='agent_setting_changed' order by id desc limit 1),
 jsonb_build_object('agent_name','Probe','field','about','new',repeat('a',64)),'About keeps a digest of the words, never the words');
select throws_ok($$select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,'the words')$$,'22023','agentSettingInvalid','and About still keeps no text of its own');
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null,'7');
select is((select details from public.company_log where action='agent_setting_changed' order by id desc limit 1),
 jsonb_build_object('agent_name','Probe','field','archive','new','7'),'a completed archive row names no value before it when none was logged');
select is(public.agent_setting_logged('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null),
 jsonb_build_object('logged',to_jsonb('7'::text),'owed',null),'and the newest value it logged is read back for the save');
-- A row a save wrote but the database refused is owed: the next save reads it back and the row it writes clears it.
select public.mark_agent_setting_row('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null,'9');
select is(public.agent_setting_logged('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null),
 jsonb_build_object('logged',to_jsonb('7'::text),'owed',to_jsonb('9'::text)),'a refused row is owed for the next save');
select public.log_agent_setting('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive','7','9');
select is(public.agent_setting_logged('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','archive',null),
 jsonb_build_object('logged',to_jsonb('9'::text),'owed',null),'the row clears what it owed');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.agent_setting_logged('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null)$$,'42501','agentSettingNotAllowed','nor a Viewer reads the mark');
select throws_ok($$select public.mark_agent_setting_row('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,repeat('b',64))$$,'42501','agentSettingNotAllowed','nor a Viewer marks a row owed');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.mark_agent_setting_row('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000b1','about',null,'sk-aaaaaaaaaaaaaaaaaaaaaaaa')$$,'22023','agentSettingInvalid','a value that looks like a key never reaches the rows owed');
reset role;
select is((select count(*)::int from public.agent_setting_owed),0,'nothing owed is left behind');
select ok(not has_function_privilege('anon','public.check_agent_setting(uuid,uuid)','execute'),'no signed-out caller reaches the check');
select ok(not has_function_privilege('anon','public.log_agent_setting(uuid,uuid,text,text,text)','execute'),'nor the log');
select ok(not has_function_privilege('anon','public.agent_setting_logged(uuid,uuid,text,text)','execute'),'nor the mark');
select ok(not has_table_privilege('authenticated','public.agent_setting_owed','select'),'and the rows owed are the functions'' alone');
select ok(has_function_privilege('authenticated','public.check_agent_setting(uuid,uuid)','execute'),'a signed-in Member reaches the check, which decides by Role');
select ok(has_function_privilege('authenticated','public.log_agent_setting(uuid,uuid,text,text,text)','execute'),'and the log');
select ok(has_function_privilege('authenticated','public.agent_setting_logged(uuid,uuid,text,text)','execute'),'and the mark');
select ok(has_function_privilege('authenticated','public.mark_agent_setting_row(uuid,uuid,text,text,text)','execute'),'and the row it owes');
select * from finish();
rollback;
