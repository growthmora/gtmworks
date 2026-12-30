begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #5132: who is still to be told of a Team chat's message is a row of ids and times that gtmworks's server alone reads and writes, one
-- for a Run, gone with the Agent and with its writer. The queries here are those of lib/team-chat-told.mjs.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5132000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f5132000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b5132000-0000-0000-0000-000000000003','authenticated','authenticated','team-chat-awaited@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b5132000-0000-0000-0000-000000000003','Sara');
set local role service_role;
insert into public.team_chat_awaited(company_id,agent_id,run_id,person_id,mentions) values
 ('10000000-0000-0000-0000-000000000001','a5132000-0000-0000-0000-000000000001','run_1','b5132000-0000-0000-0000-000000000003',array['20000000-0000-0000-0000-000000000001']::uuid[]),
 ('10000000-0000-0000-0000-000000000001','a5132000-0000-0000-0000-000000000001','run_2','20000000-0000-0000-0000-000000000002','{}');
insert into public.team_chat_awaited(company_id,agent_id,run_id,person_id) values
 ('10000000-0000-0000-0000-000000000001','a5132000-0000-0000-0000-000000000001','run_1','20000000-0000-0000-0000-000000000002') on conflict (agent_id,run_id) do nothing;
select is((select string_agg(right(person_id::text,1),',' order by run_id) from public.team_chat_awaited),'3,2','the same Run sent again keeps its first writer');
select is((select string_agg(t.run_id||' '||a.profile,',' order by t.run_id) from public.team_chat_awaited t join public.hermes_agents a on a.id=t.agent_id),'run_1 co-10000000000000000000000000000001,run_2 co-10000000000000000000000000000001','the server reads each with its Agent''s profile');
select throws_ok($$insert into public.team_chat_awaited(company_id,agent_id,run_id,person_id) values ('10000000-0000-0000-0000-000000000002','a5132000-0000-0000-0000-000000000001','run_3','20000000-0000-0000-0000-000000000002')$$,'23503',null,'none under another Company than the Agent''s');
reset role;
set local role authenticated;
select throws_ok($$select 1 from public.team_chat_awaited$$,'42501',null,'no signed-in caller reads the table');
select throws_ok($$delete from public.team_chat_awaited$$,'42501',null,'nor changes it');
reset role;
delete from public.people where id='b5132000-0000-0000-0000-000000000003';
select is((select string_agg(run_id,',') from public.team_chat_awaited),'run_2','a writer''s rows go with them');
delete from public.hermes_agents where id='a5132000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.team_chat_awaited),0,'and an Agent''s with it');
select * from finish();
rollback;
