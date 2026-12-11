begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
-- #2297 (#2020): an Agent's name is judged by public.secret_like when it is written new, never when it is stored. A name the
-- Agent had before the list grew is not copied into a new row of the Activity log: the row leaves it out and says it was
-- withheld. A name written new is still refused, and the Engine's own list does not store a name that matches.
-- RS Learning: 1 Owner, 2 Manager. The Agent's name matches the wider list ("password: …"), as if stored before it grew.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b2297000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Desk password: hunter2hunter2',false,'ab-stored-desk'),
 ('b2297000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Plain Desk',false,'ab-plain-desk');
select ok(public.secret_like('Desk password: hunter2hunter2'),'the stored name matches the check');
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',id from public.hermes_agents where id::text like 'b2297000-%';
create function pg_temp.rows(agent uuid) returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(details order by id),'[]') from public.company_log where agent_id=agent;
$$;

-- An act of the Agent writes a row without its name.
select public.log_agent_event('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',null,
 'b2297000-0000-0000-0000-000000000001','ATTACH_HERMES_AGENT',jsonb_build_object('job','Answers.'));
select is(pg_temp.rows('b2297000-0000-0000-0000-000000000001'),jsonb_build_array(jsonb_build_object('job','Answers.','withheld_agent_name',true)),
 'an Agent stored with a name that matches acts: the new row has no name and says one was withheld');
select is((select details::text like '%hunter2%' from public.company_log where agent_id='b2297000-0000-0000-0000-000000000001'),false,
 'nothing of the name is in the row');
-- A writer that builds its own row (the journal readers do) is held to the same rule.
select is(public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','2297456789abcdef0123456789ab2297',
 '20000000-0000-0000-0000-000000000001','b2297000-0000-0000-0000-000000000001','Weekly report','0 9 * * 4',extract(epoch from now())),true,
 'the plugin''s journaled act is recorded');
select is((select details ? 'agent_name' from public.company_log where details->>'act'='2297456789abcdef0123456789ab2297'),false,
 'and its row leaves the name out');
select is((select details->>'withheld_agent_name' from public.company_log where details->>'act'='2297456789abcdef0123456789ab2297'),'true',
 'and says it was withheld');
-- An Agent that is the row's actor carries its name in the row's actor_name too: that is left out the same way.
select public.record_agent_save('10000000-0000-0000-0000-000000000001','2297aaaaaaaaaaaaaaaaaaaaaaaaaaaa','ab-stored-desk','skill_learned','faq-tuesday',extract(epoch from now()));
select is((select row(actor_name,details->>'withheld_actor_name',details->>'withheld_agent_name',details ? 'agent_name')::text
 from public.company_log where details->>'act'='2297aaaaaaaaaaaaaaaaaaaaaaaaaaaa'),row(null,'true','true',false)::text,
 'an Agent''s own save leaves its name out of the row''s actor too, and says so');
-- An Agent whose name does not match is named as before.
select public.log_agent_event('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',null,
 'b2297000-0000-0000-0000-000000000002','ATTACH_HERMES_AGENT',jsonb_build_object('job','Answers.'));
select is(pg_temp.rows('b2297000-0000-0000-0000-000000000002'),jsonb_build_array(jsonb_build_object('agent_name','Plain Desk','job','Answers.')),
 'an Agent whose name does not match is named in its row');

-- A rename of the Agent writes no matching name into the row, and the name it is given is judged as ever.
set local role service_role;
select is(public.rename_agent('10000000-0000-0000-0000-000000000001','b2297000-0000-0000-0000-000000000001','Docs Desk','20000000-0000-0000-0000-000000000002'),
 'Docs Desk','a Manager renames the Agent that holds the stored name');
reset role;
select is((select details from public.company_log where agent_id='b2297000-0000-0000-0000-000000000001' and details->>'field'='name'),
 jsonb_build_object('agent_name','Docs Desk','field','name','withheld_old',true,'new','Docs Desk'),
 'the row writes no matching name into old: it says the old name was withheld');
set local role service_role;
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','b2297000-0000-0000-0000-000000000002','secret: abc12345','20000000-0000-0000-0000-000000000002')$$,
 '22023','agentNameInvalid','renaming any Agent to a name that matches is still refused');
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','b2297000-0000-0000-0000-000000000001','Desk password: hunter2hunter2','20000000-0000-0000-0000-000000000002')$$,
 '22023','agentNameInvalid','and so is putting the stored name back');

-- The Engine's own list: a profile whose name matches is stored under a neutral name, and the job it lacks is not
-- given the matching name either; one that does not match is stored as it is.
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001',
 '[{"profile":"ag-b2297000000000000000000000000003","name":"Bot token: abcdef123456"},{"profile":"ag-b2297000000000000000000000000004","name":"Fine Desk","speciality":"Does things."}]'::jsonb,
 '20000000-0000-0000-0000-000000000001'),array['b2297000-0000-0000-0000-000000000003','b2297000-0000-0000-0000-000000000004']::uuid[],
 'the Engine''s profile whose name matches is added, and the one beside it is');
reset role;
select is((select row(a.name,g.details->>'job')::text from public.hermes_agents a join public.company_log g on g.agent_id=a.id where a.id='b2297000-0000-0000-0000-000000000003'),
 row('Agent b2297000','Agent b2297000')::text,'under a neutral name, which is its job in the log too: nothing of the name is stored');
select is((select row(a.name,g.details->>'job')::text from public.hermes_agents a join public.company_log g on g.agent_id=a.id where a.id='b2297000-0000-0000-0000-000000000004'),row('Fine Desk','Does things.')::text,
 'and a name that does not match is stored as it is, with the job the Engine gave it');
select * from finish();
rollback;
