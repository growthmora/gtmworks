begin;
create extension if not exists pgtap with schema extensions;
select plan(5);
-- #4650: as a web process starts, it finds the Conversations whose Turns still run on a Company's Engine, by the stored
-- sessions the Engine names (lib/conversation-turns-resume.mjs), with the service role, which the table itself refuses.
-- RS Learning and a second Company each have a Conversation on a session of one name.
insert into public.companies(id,name,slug) values ('10000000-0000-0000-0000-000000004650','Second','second-4650');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a4650000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f4650000-0000-0000-0000-000000000001','Ads',false,'ag-ads'),
 ('a4650000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000004650','f4650000-0000-0000-0000-000000000002','Other',false,'ag-other');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c4650000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a4650000-0000-0000-0000-000000000001','Ads','running'),
 ('c4650000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a4650000-0000-0000-0000-000000000001','Ads','idle'),
 ('c4650000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',null,'Gone','agentless'),
 ('c4650000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000004650','20000000-0000-0000-0000-000000000001','a4650000-0000-0000-0000-000000000002','Other','running');
create temporary table told on commit drop as select * from public.conversations_of_sessions(null,null) limit 0;
grant select, insert on told to service_role;

set local role service_role;
insert into told select * from public.conversations_of_sessions('10000000-0000-0000-0000-000000000001',array['running','agentless','nobody']);
select is((select jsonb_agg(to_jsonb(t)) from told t),
 '[{"conversation":"c4650000-0000-0000-0000-000000000001","agent":"a4650000-0000-0000-0000-000000000001","session":"running","profile":"ag-ads"}]'::jsonb,
 'the server is told the named sessions'' Conversations of the named Company, each with its Agent and profile, and nothing more');
select is_empty($$select * from public.conversations_of_sessions('10000000-0000-0000-0000-000000000001',array[]::text[])$$,'no session named answers none');
select throws_ok($$select id from public.conversations$$,'42501',null,'the table itself still refuses the server');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select * from public.conversations_of_sessions('10000000-0000-0000-0000-000000000001',array['running'])$$,'42501',null,'no signed-in person asks it, an Administrator included');
reset role;
set local role anon;
select throws_ok($$select * from public.conversations_of_sessions('10000000-0000-0000-0000-000000000001',array['running'])$$,'42501',null,'nobody signed out asks it');
reset role;
select * from finish();
rollback;
