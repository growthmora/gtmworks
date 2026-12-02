begin;
create extension if not exists pgtap with schema extensions;
select plan(20);
-- #660. RS Learning (1) holds a key; Lead on the Company's own profile; two Agents on profiles of their own waiting for a
-- model. R&S Consultations (2) holds no key. Since #1097 an Agent's profile is named in its row alone, written once the
-- Engine made it, so no set-up flag holds a wait back: every waiting Agent on a profile of its own is listed.
insert into public.hermes_agents(id,company_id,name,speciality,is_default,profile) values
 ('e6600000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001'),
 ('e6600000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','المحتوى','Content',false,'ag-e6600000000000000000000000000001'),
 ('e6600000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','الإعلانات','Ads',false,'ag-e6600000000000000000000000000002'),
 ('e6600000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000002','Lead two','General',true,'co-10000000000000000000000000000002'),
 ('e6600000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','Writer two','Writing',false,'ag-e6600000000000000000000000000003');
insert into public.company_shared_spaces(company_id,folder) values
 ('10000000-0000-0000-0000-000000000001','/opt/data/profiles/cs-10000000000000000000000000000001/skills'),
 ('10000000-0000-0000-0000-000000000002','/opt/data/profiles/cs-10000000000000000000000000000002/skills');
insert into public.company_key_holds(company_id,provider,held,version) values
 ('10000000-0000-0000-0000-000000000001','opencode-go',true,3),('10000000-0000-0000-0000-000000000001','anthropic',false,2);
insert into public.agent_key_waits(agent_id,company_id) values
 ('e6600000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 ('e6600000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001'),
 ('e6600000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002');

set local role authenticated;
select throws_ok($$select * from public.agent_key_wait_work()$$,'42501',null,'a signed-in person cannot list the waits');
select throws_ok($$select public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',3)$$,'42501',null,'nor end one');
reset role;
set local role service_role;
select results_eq($$select company_id,agent_id,profile,space,keeper,seen from public.agent_key_wait_work()$$,
 $$values ('10000000-0000-0000-0000-000000000001'::uuid,'e6600000-0000-0000-0000-000000000001'::uuid,'ag-e6600000000000000000000000000001',
  'cs-10000000000000000000000000000001','co-10000000000000000000000000000001',3::bigint),
  ('10000000-0000-0000-0000-000000000001'::uuid,'e6600000-0000-0000-0000-000000000002'::uuid,'ag-e6600000000000000000000000000002',
  'cs-10000000000000000000000000000001','co-10000000000000000000000000000001',3::bigint)$$,
 'the worker lists each wait on an Agent''s own profile, only in a Company holding a key, with its space, Lead''s profile and the change count');
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000002',3),false,'a profile that is not the Agent''s ends nothing');
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',null),false,'nor does a release with no count');
reset role;
update public.company_key_holds set version=4 where company_id='10000000-0000-0000-0000-000000000001' and provider='anthropic';
set local role service_role;
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',3),false,'a key change since the count read leaves the wait');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='e6600000-0000-0000-0000-000000000001'),1,'so it is still waiting');
update public.company_key_holds set changing=true where company_id='10000000-0000-0000-0000-000000000001' and provider='opencode-go';
set local role service_role;
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',4),false,'a key change still under way, begun before the count was read, leaves the wait');
reset role;
update public.company_key_holds set changing=false where company_id='10000000-0000-0000-0000-000000000001' and provider='opencode-go';
set local role service_role;
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',4),true,'once the Engine says its profile answers, its wait ends');
reset role;
select is((select count(*)::int from public.agent_key_waits where agent_id='e6600000-0000-0000-0000-000000000001'),0,'it leaves the waits');
select is((select count(*)::int from public.agent_key_waits where agent_id='e6600000-0000-0000-0000-000000000002'),1,'and the other Agent still waits');
set local role service_role;
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000001','ag-e6600000000000000000000000000001',4),false,'a second release ends nothing');
select is((select array_agg(profile) from public.agent_key_wait_work()),array['ag-e6600000000000000000000000000002'],'the other Agent''s wait is still listed');
reset role;
update public.hermes_agents set profile='co-10000000000000000000000000000001' where id='e6600000-0000-0000-0000-000000000002';
set local role service_role;
select is((select count(*)::int from public.agent_key_wait_work()),0,'an Agent on its Company''s profile has no profile of its own to give keys to');
reset role;

-- #1152: R&S Consultations (2) holds no key, so its Agent's wait is a clean-up: the worker takes from its own profile any
-- key a pass wrote after the removal, then ends it the same way.
set local role authenticated;
select throws_ok($$select * from public.agent_key_clean_work()$$,'42501',null,'a signed-in person cannot list the clean-ups');
reset role;
set local role service_role;
select results_eq($$select company_id,agent_id,profile,space,seen from public.agent_key_clean_work()$$,
 $$values ('10000000-0000-0000-0000-000000000002'::uuid,'e6600000-0000-0000-0000-000000000003'::uuid,'ag-e6600000000000000000000000000003',
  'cs-10000000000000000000000000000002',0::bigint)$$,
 'the worker lists each wait on an Agent''s own profile in a Company holding no key, with its space and the change count');
reset role;
insert into public.company_key_holds(company_id,provider,held,version) values ('10000000-0000-0000-0000-000000000002','openrouter',false,1);
set local role service_role;
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000003','ag-e6600000000000000000000000000003',0),false,'a removal since the count read leaves the clean-up');
select is(public.release_agent_key_wait('e6600000-0000-0000-0000-000000000003','ag-e6600000000000000000000000000003',1),true,'once the profile holds no removed key, its wait ends');
select is((select count(*)::int from public.agent_key_clean_work()),0,'and it is no longer listed');
reset role;
select is((select count(*)::int from public.agent_key_waits where company_id='10000000-0000-0000-0000-000000000001'),1,'a Company holding a key is never listed for a clean-up');

select * from finish();
rollback;
