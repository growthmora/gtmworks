begin;
create extension if not exists pgtap with schema extensions;
select plan(19);
-- #2082: who stopped a Turn of an Agent's team chat is one row by the Turn's execution generation, written by the signed-in
-- Member through write_team_chat_stop (an active Member who is not a Viewer, on an Agent of the Company they may see) and
-- read through team_chat_stops_since, which names the Member. Nobody edits a row. RS Learning: 1 Owner, 2 Manager,
-- 3 Contributor, 4 Viewer; another Company's Member (b2082…) reads and writes nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a2082000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f2082000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a2082000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f2082000-0000-0000-0000-000000000002','Nour',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b2082000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-stops-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b2082000-0000-0000-0000-000000000001','من شركة تانية');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b2082000-0000-0000-0000-000000000001','manager');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',3)$$,'the Owner writes a Turn''s stop on the main Agent');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002',1)$$,'and on an Agent hidden from others');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',-1)$$,'22023','teamChatStopInvalid','a generation below zero is refused');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',3)$$,'a Manager who stops the same Turn later writes without error');
select is((select count(*)::int from public.team_chat_stops where agent_id='a2082000-0000-0000-0000-000000000001'),1,'the same Turn is one row');
select is((select name from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','2000-01-01')),(select name from public.people where id='20000000-0000-0000-0000-000000000001'),'and the first stop keeps its name');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',4)$$,'a Manager stops the next Turn');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002',2)$$,'P0002','teamChatNotFound','and not one on an Agent hidden from them');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',5)$$,'a Contributor stops a Turn');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',6)$$,'42501','teamChatNotAllowed','a Viewer may not stop one');
select is((select count(*)::int from public.team_chat_stops),3,'a Viewer reads the rows of the Agents they see, never the hidden one');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','2000-01-01')),3,'and the names beside them');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002','2000-01-01')),0,'but none of the hidden Agent''s');

select set_config('request.jwt.claim.sub','b2082000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',7)$$,'42501','teamChatNotAllowed','a Member of another Company may not write');
select is((select count(*)::int from public.team_chat_stops),0,'nor read the table');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','2000-01-01')),0,'nor the names');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.team_chat_stops where agent_id='a2082000-0000-0000-0000-000000000002'),0,'the Manager does not read the hidden Agent''s row');
reset role;
select is((select count(*)::int from pg_policies where schemaname='public' and tablename='team_chat_stops' and cmd<>'SELECT'),0,'no policy lets a Member insert, change or delete a row');
-- A row from another chat that held the same number a minute ago is written over.
update public.team_chat_stops set created_at=now()-interval '2 minutes' where agent_id='a2082000-0000-0000-0000-000000000001' and execution_generation=3;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',3);
select is((select name from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001',now()-interval '1 minute') where execution_generation=3),(select name from public.people where id='20000000-0000-0000-0000-000000000003'),'a row older than a minute is written over by the new stop');
reset role;
select * from finish();
rollback;
