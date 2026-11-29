begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #1028: when each Member last opened each Agent's team chat is one row per Member and Agent, written by open_team_chat
-- and read by team_chat_opened, each as the signed-in Member for their own rows only. Any Member shown the Agent opens it,
-- a Viewer too; an Agent hidden from them is none of theirs. RS Learning: 1 Owner, 2 Manager, 4 Viewer; another
-- Company's Member (b1028…) opens nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1028000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1028000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001'),
 ('a1028000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f1028000-0000-0000-0000-000000000002','Nour','Marketing',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b1028000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-opens-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b1028000-0000-0000-0000-000000000001','من شركة تانية');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b1028000-0000-0000-0000-000000000001','manager');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000001'),true,'the Owner opens the main Agent''s team chat');
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000002'),true,'and a hidden Agent''s, which the Owner is shown');
select is((select count(*)::int from public.team_chat_opened('10000000-0000-0000-0000-000000000001')),2,'the Owner reads both of their own opens');
select throws_ok($$select count(*) from public.team_chat_opens$$,'42501',null,'no Member reads the table itself');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000001'),true,'a Viewer opens a team chat they read');
select is((select count(*)::int from public.team_chat_opened('10000000-0000-0000-0000-000000000001')),1,'and reads only their own open, not the Owner''s');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000002'),false,'a Manager does not open an Agent hidden from them');
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-00000000dead'),false,'nor an Agent that does not exist');
select is((select count(*)::int from public.team_chat_opened('10000000-0000-0000-0000-000000000001')),0,'and has no open of their own');

select set_config('request.jwt.claim.sub','b1028000-0000-0000-0000-000000000001',true);
select is(public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000001'),false,'a Member of another Company opens nothing here');
select is((select count(*)::int from public.team_chat_opened('10000000-0000-0000-0000-000000000001')),0,'nor reads any open here');
reset role;
-- A time never moves back: an open written at an earlier moment leaves the later one.
update public.team_chat_opens set opened_at=now()+interval '1 hour' where person_id='20000000-0000-0000-0000-000000000001' and agent_id='a1028000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select public.open_team_chat('10000000-0000-0000-0000-000000000001','a1028000-0000-0000-0000-000000000001');
select ok((select opened_at>now()+interval '30 minutes' from public.team_chat_opened('10000000-0000-0000-0000-000000000001') where agent='a1028000-0000-0000-0000-000000000001'),'an open never moves the time back');
reset role;
select * from finish();
rollback;
