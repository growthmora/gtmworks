begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
-- #1096: the main Agent is the Company's own Agent. An Owner removes another Agent; the main Agent is refused, and no
-- function moves the mark or names a replacement.
insert into public.hermes_agents(company_id,name,speciality,is_default,profile) values
 ('10000000-0000-0000-0000-000000000001','Mona','Writing',true,'co-10000000000000000000000000000001'),
 ('10000000-0000-0000-0000-000000000001','Nour','Design',false,'co-10000000000000000000000000000001'),
 ('10000000-0000-0000-0000-000000000002','Shared','Writing',true,'co-10000000000000000000000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.manage_hermes_agent('10000000-0000-0000-0000-000000000001',(select id from public.hermes_agents where name='Nour'))$$,'42501','hermesNotAllowed','a Manager cannot remove an Agent');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.manage_hermes_agent('10000000-0000-0000-0000-000000000001',(select id from public.hermes_agents where name='Nour'))$$,'the Owner removes another Agent');
select is((select details ? 'replacement_id' from public.company_log where action='agent_removed' and company_id='10000000-0000-0000-0000-000000000001'),false,'the log records no replacement');
select throws_ok($$select public.manage_hermes_agent('10000000-0000-0000-0000-000000000001',(select id from public.hermes_agents where name='Mona'))$$,'P0001','hermesMainAgent','removing the main Agent is refused');
select throws_ok($$select public.manage_hermes_agent('10000000-0000-0000-0000-000000000001','ffffffff-ffff-ffff-ffff-ffffffffffff')$$,'P0002','hermesAgentNotFound','an unknown Agent is not found');
select is(to_regprocedure('public.manage_hermes_agent(uuid,text,uuid,uuid)'),null::regprocedure,'no function takes an intent or a replacement');
select throws_ok($$update public.hermes_agents set is_default=false$$,'42501',null,'direct writes cannot bypass default rules');
reset role;
select throws_ok($$insert into public.hermes_agents(company_id,name,speciality,is_default,profile) values ('10000000-0000-0000-0000-000000000001','Other','Design',true,'co-10000000000000000000000000000001')$$,'23505',null,'unique index independently forbids a second default');
select throws_ok($$insert into public.hermes_agents(company_id,name,speciality,is_default,profile) values ('10000000-0000-0000-0000-000000000001','Other','Design',true,'elsewhere')$$,'42501','hermesMainNotOwn','a main Agent that is not on the Company''s own profile is refused');
insert into public.hermes_agents(company_id,name,speciality,profile) values ('10000000-0000-0000-0000-000000000001','Other','Design','elsewhere');
select throws_ok($$update public.hermes_agents set is_default=true where name='Other'$$,'42501','hermesMainNotOwn','and the mark cannot be moved onto it either');
select ok((select relrowsecurity from pg_class where oid='public.hermes_agents'::regclass),'RLS enabled');
select ok(not has_function_privilege('anon','public.manage_hermes_agent(uuid,uuid)','execute'),'anonymous callers cannot remove agents');
select ok(has_function_privilege('authenticated','public.manage_hermes_agent(uuid,uuid)','execute'),'a signed-in person may ask to remove one');
select is((select array_agg(name) from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default),array['Mona'],'the refused removal left the Company''s own Agent main');
select * from finish();
rollback;
