begin;
create extension if not exists pgtap with schema extensions;
select plan(34);
-- #31: an Agent's Routine is changed by an active Owner or Manager of its Company only, and each change is one row of
-- the Company log naming who, the Agent, the Routine and its schedule. RS Learning: 1 Owner, 2 Manager, 3 Contributor,
-- 4 Viewer. Written without the guards, as memory_notes.sql does.
insert into public.agent_profiles(agent_id,company_id) values ('e1000000-0000-0000-0000-000000000192','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values('e1000000-0000-0000-0000-000000000191','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000191','Lead',true,'co-10000000000000000000000000000001'),
 ('e1000000-0000-0000-0000-000000000192','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000192','Ads',false,'ag-e1000000000000000000000000000192'),
 ('e1000000-0000-0000-0000-000000000193','10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000193','Sara',true,'co-10000000000000000000000000000003');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Ads summary',null)$$,'the Owner may change a Routine of the Agent');
select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Ads summary','0 9 * * *','7a000000-0000-0000-0000-000000000001');
select is((select jsonb_build_array(actor_id,actor_kind,subject,agent_id,action,details) from public.company_log where action='routine_created' order by id desc limit 1),
 jsonb_build_array('20000000-0000-0000-0000-000000000001','person','agent','e1000000-0000-0000-0000-000000000192','routine_created',jsonb_build_object('agent_name','Ads','routine','Ads summary','schedule','0 9 * * *','change','7a000000-0000-0000-0000-000000000001')),
 'a new Routine is one row naming who, the Agent, the Routine and its schedule');
select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Ads summary',null,'7a000000-0000-0000-0000-000000000002');
select is((select details from public.company_log where action='routine_paused' order by id desc limit 1),
 jsonb_build_object('agent_name','Ads','routine','Ads summary','change','7a000000-0000-0000-0000-000000000002'),'a pause names the Routine and no schedule');

-- The same change written again (a retry after a lost answer) is still one row.
select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Ads summary',null,'7a000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.company_log where action='routine_paused'),1,'a change written twice by its key is one row');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Ads summary',null)$$,'a Manager may change one');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_changed','Ads summary','30 8 * * 1','7a000000-0000-0000-0000-000000000003')$$,'and the change is logged as theirs');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_run','Ads summary',null,'7a000000-0000-0000-0000-000000000004')$$,'a run now is logged');
select lives_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Facebook page password is Safwa#Page2027',null,true)$$,'a Manager too may change a Routine whose stored title now matches');

-- #2020: a title the Engine already holds is allowed when it is passed as stored, and stays out of the row; one written
-- new is still refused.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Facebook page password is Safwa#Page2027',null,true)$$,'a stored title that now matches is allowed when it is passed as stored');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_paused','Facebook page password is Safwa#Page2027',null,'7a000000-0000-0000-0000-000000000009',true)$$,'and its pause is logged');
select is((select row(details ? 'routine',(details->>'withheld')::boolean)::text from public.company_log
 where details->>'change'='7a000000-0000-0000-0000-000000000009'),
 row(false,true)::text,'with the title kept out of the row and marked withheld');
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_text_changed','Facebook page password is Safwa#Page2027','text','7a000000-0000-0000-0000-000000000010',true)$$,'a text edit of it is logged too');
select is((select row(details ? 'routine',(details->>'withheld')::boolean,details->>'new')::text from public.company_log
 where details->>'change'='7a000000-0000-0000-0000-000000000010'),
 row(false,true,'text')::text,'with the title kept out and what changed named');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Facebook page password is Safwa#Page2027','0 9 * * *','7a000000-0000-0000-0000-000000000011')$$,'22023','routineInvalid','a new title that matches is still refused');
select throws_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_text_changed','Facebook page password is Safwa#Page2027','name','7a000000-0000-0000-0000-000000000012')$$,'22023','routineInvalid','and a rename to one is refused');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_deleted','Facebook page password is Safwa#Page2027',null,'7a000000-0000-0000-0000-000000000013',true)$$,'and deleting it is allowed and logged');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000191','routine_paused','Lead summary',null)$$,'42501','routineNotAllowed','a Contributor may not change a Routine, even of the main Agent');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000191','routine_paused','Lead summary',null,'7a000000-0000-0000-0000-000000000005')$$,'42501','routineNotAllowed','nor log one');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000191','routine_paused','Lead summary',null)$$,'42501','routineNotAllowed','nor a Viewer');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000191','routine_run','Lead summary',null,'7a000000-0000-0000-0000-000000000006')$$,'42501','routineNotAllowed','who logs nothing either');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000193','routine_paused','Sara summary',null)$$,'42501','routineNotAllowed','an Agent of another Company is never changed from this one');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Ads summary','rm -rf /','7a000000-0000-0000-0000-000000000007')$$,'22023','routineInvalid','a schedule that is not a cron expression is refused');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_dropped','Ads summary',null,'7a000000-0000-0000-0000-000000000008')$$,'22023','routineInvalid','so is an act that is not a Routine change');
reset role;
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Ads summary',null)$$,'22023','routineInvalid','the check refuses before the Engine what the log would refuse: a new Routine with no schedule');
select is((select count(*)::int from public.company_log where action like 'routine_%'),7,'refused changes write no log row');
-- Read as the database, past the log's own row-level security.
select is((select actor_id from public.company_log where action='routine_changed' order by id desc limit 1),'20000000-0000-0000-0000-000000000002'::uuid,'the Manager is named');
select ok(not has_function_privilege('anon','public.log_routine_change(uuid,uuid,text,text,text,uuid,boolean,text)','execute'),'no signed-out caller reaches the log');
-- #3707, the Routines slice: a one-time Routine's schedule is the Engine's ISO moment in UTC; how a Routine runs is one
-- edit naming the parts that changed; a Routine made from a blueprint is its own act.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Launch note','2027-01-05T08:30:00Z','7a000000-0000-0000-0000-000000000020')$$,'a one-time Routine is logged with its moment');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_created','Launch note','2027-13-05T08:30:00Z','7a000000-0000-0000-0000-000000000021')$$,'22023','routineInvalid','a moment that is no date is refused');
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_options_changed','Ads summary','repeat effort after','7a000000-0000-0000-0000-000000000022')$$,'how a Routine runs is one edit naming its parts');
select is((select details->>'new' from public.company_log where action='routine_options_changed' order by id desc limit 1),'repeat effort after','the parts are kept as named');
select throws_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_options_changed','Ads summary','script','7a000000-0000-0000-0000-000000000023')$$,'22023','routineInvalid','a part gtmworks does not change is refused');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000192','routine_blueprint_used','Custom reminder',null,'7a000000-0000-0000-0000-000000000024')$$,'a Routine from a blueprint is its own act');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000000191','routine_options_changed','Lead summary','effort','7a000000-0000-0000-0000-000000000025')$$,'42501','routineNotAllowed','a Viewer changes how no Routine runs');
reset role;
select * from finish();
rollback;
