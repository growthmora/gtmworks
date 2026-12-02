begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
-- #992: an Agent the main Agent's plugin made, once gtmworks adds it (adopt_engine_agents), waits for its Company's keys
-- when the Company holds one, as an Agent made before #887 did, so the worker's key-giving pass (agent_key_wait_work,
-- release_agent_key_wait) gives its profile the space's keys and the main Agent's model. A Company holding no key adds it
-- with no wait. The Agent is never refused for lacking a record its row already names (#1097).
-- RS Learning (1) holds only a Provider's API key in its shared space; R&S Consultations (2) holds none; the third
-- Company holds only a tool's key.
insert into public.company_profiles(company_id,profile) values
 ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001'),
 ('10000000-0000-0000-0000-000000000002','co-10000000000000000000000000000002'),
 ('10000000-0000-0000-0000-000000000003','co-10000000000000000000000000000003')
 on conflict do nothing;
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a9920000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead','General',true,'co-10000000000000000000000000000001'),
 ('a9920000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Lead two','General',true,'co-10000000000000000000000000000002'),
 ('a9920000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003',gen_random_uuid(),'Lead three','General',true,'co-10000000000000000000000000000003');
insert into public.company_shared_spaces(company_id,folder) values
 ('10000000-0000-0000-0000-000000000001','/opt/data/profiles/cs-10000000000000000000000000000001/skills'),
 ('10000000-0000-0000-0000-000000000002','/opt/data/profiles/cs-10000000000000000000000000000002/skills'),
 ('10000000-0000-0000-0000-000000000003','/opt/data/profiles/cs-10000000000000000000000000000003/skills')
 on conflict do nothing;
insert into public.company_key_holds(company_id,provider,held,version) values
 ('10000000-0000-0000-0000-000000000001','openrouter',true,2),
 ('10000000-0000-0000-0000-000000000003','tool.exa_api_key',true,1);

-- The Owner's ask, in the Company holding a Provider's key.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b9920000000000000000000000000001","name":"SEO","speciality":"Writes the blog."}]'::jsonb,
 '20000000-0000-0000-0000-000000000001'),array['b9920000-0000-0000-0000-000000000001']::uuid[],'the Agent the plugin made is added');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='b9920000-0000-0000-0000-000000000001' and company_id='10000000-0000-0000-0000-000000000001'),1,
 'and waits for its Company''s keys, as the Company holds one');
set local role service_role;
select results_eq($$select agent_id,profile,space,keeper,seen from public.agent_key_wait_work() where company_id='10000000-0000-0000-0000-000000000001'$$,
 $$values ('b9920000-0000-0000-0000-000000000001'::uuid,'ag-b9920000000000000000000000000001','cs-10000000000000000000000000000001','co-10000000000000000000000000000001',2::bigint)$$,
 'the worker''s key-giving pass lists it, with the space, the main Agent''s profile and the change count');
reset role;
select is(public.agent_profile_refusal('ag-b9920000000000000000000000000001','10000000-0000-0000-0000-000000000001','b9920000-0000-0000-0000-000000000001'),
 'agentToolsPending','while it waits a message to it waits too');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select state from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent='b9920000-0000-0000-0000-000000000001'),'waiting',
 'the Owner sees it waiting');
select ok(exists(select 1 from public.waiting_list('10000000-0000-0000-0000-000000000001') where kind='agent_key' and title='SEO'),'and in Waiting on you');
reset role;
select set_config('request.jwt.claim.sub','',true);

-- Once the Engine says its profile answers, the wait ends and it is no longer shown waiting.
set local role service_role;
select is(public.release_agent_key_wait('b9920000-0000-0000-0000-000000000001','ag-b9920000000000000000000000000001',2),true,'the worker ends its wait');
reset role;
select is(public.agent_profile_refusal('ag-b9920000000000000000000000000001','10000000-0000-0000-0000-000000000001','b9920000-0000-0000-0000-000000000001'),
 null,'then a message to it is sent: its own profile is named in its row, with no second record (#1097)');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select isnt((select state from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent='b9920000-0000-0000-0000-000000000001'),'waiting',
 'and it is not shown waiting any more');
reset role;
select set_config('request.jwt.claim.sub','',true);

-- The slow check's find waits too.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b9920000000000000000000000000002","name":"Ads","speciality":""}]'::jsonb,null),
 array['b9920000-0000-0000-0000-000000000002']::uuid[],'one the slow check found is added');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='b9920000-0000-0000-0000-000000000002'),1,'and waits for the keys as well');

-- A Company with no key adds it with no wait, and a message to it is sent at once.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000002','[{"profile":"ag-b9920000000000000000000000000003","name":"Writer","speciality":"Writes."}]'::jsonb,null),
 array['b9920000-0000-0000-0000-000000000003']::uuid[],'an Agent made in a Company holding no key is added');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='b9920000-0000-0000-0000-000000000003'),0,'with no wait');
select is(public.agent_profile_refusal('ag-b9920000000000000000000000000003','10000000-0000-0000-0000-000000000002','b9920000-0000-0000-0000-000000000003'),
 null,'and a message to it is sent');

-- A tool's key held before the Agent was made is waited for as a Provider's is, so the pass gives it.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000003','[{"profile":"ag-b9920000000000000000000000000004","name":"Research","speciality":"Searches."}]'::jsonb,null),
 array['b9920000-0000-0000-0000-000000000004']::uuid[],'an Agent made in a Company holding only a tool''s key is added');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='b9920000-0000-0000-0000-000000000004'),1,'a Company holding only a tool''s key makes it wait for that key');
set local role service_role;
select is((select array_agg(profile) from public.agent_key_wait_work() where company_id='10000000-0000-0000-0000-000000000003'),array['ag-b9920000000000000000000000000004'],
 'and the worker''s key-giving pass lists it, to give it that key');
-- The last key gone, there is nothing to give it: the key-giving pass leaves it, and its wait is kept only as the
-- clean-up that takes a removed key off its profile (#1152); it is not shown waiting and a message to it is sent.
select lives_ok($$select public.settle_provider_key_holds('10000000-0000-0000-0000-000000000003','{}'::text[])$$,'the space''s read says it holds no key');
select is((select count(*)::int from public.agent_key_wait_work() where company_id='10000000-0000-0000-0000-000000000003'),0,
 'once the Company holds no key, the key-giving pass no longer lists it');
select is((select array_agg(profile) from public.agent_key_clean_work() where company_id='10000000-0000-0000-0000-000000000003'),array['ag-b9920000000000000000000000000004'],
 'only the clean-up of a removed key does');
reset role;
select is(public.agent_profile_refusal('ag-b9920000000000000000000000000004','10000000-0000-0000-0000-000000000003','b9920000-0000-0000-0000-000000000004'),
 null,'and a message to it is sent');

select * from finish();
rollback;
