begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
-- #1027: who wrote a message in an Agent's team chat is one row, written by the signed-in Member through
-- write_team_chat_writer: an active Member who is not a Viewer, on an Agent of the Company they may see, keyed by the
-- Engine's delivery id. Nobody edits the rows; a Member reads the rows of the Agents they see. RS Learning: 1 Owner,
-- 2 Manager, 3 Contributor, 4 Viewer; another Company's Member (b1027…) reads nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1027000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1027000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001'),
 ('a1027000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f1027000-0000-0000-0000-000000000002','Nour','Marketing',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b1027000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b1027000-0000-0000-0000-000000000001','من شركة تانية');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b1027000-0000-0000-0000-000000000001','manager');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$,'the Owner writes a message''s row on the main Agent');
select lives_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000002','cccccccccccccccccccccccccccccccc')$$,'and on an Agent hidden from others');
select lives_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$$,'the same delivery written again is the same row');
select is((select count(*)::int from public.team_chat_writers),2,'two rows, not three: the same delivery is one');
select throws_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','short')$$,'22023','teamChatMessageInvalid','a delivery id that is not the Engine''s shape is refused');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')$$,'a Manager writes a message''s row on an Agent they see');
select throws_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000002','dddddddddddddddddddddddddddddddd')$$,'P0002','teamChatNotFound','and not on an Agent hidden from them');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$$,'a Contributor writes a message''s row');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','ffffffffffffffffffffffffffffffff')$$,'42501','teamChatNotAllowed','a Viewer may not write');
select is((select count(*)::int from public.team_chat_writers),3,'a Viewer reads the rows of the Agents they see, never the hidden one');

select set_config('request.jwt.claim.sub','b1027000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.write_team_chat_writer('10000000-0000-0000-0000-000000000001','a1027000-0000-0000-0000-000000000001','99999999999999999999999999999999')$$,'42501','teamChatNotAllowed','a Member of another Company may not write');
select is((select count(*)::int from public.team_chat_writers),0,'nor read');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.team_chat_writers where agent_id='a1027000-0000-0000-0000-000000000002'),0,'the Manager does not read the hidden Agent''s row');
select is((select count(*)::int from public.team_chat_writers),3,'while the rows of the Agents they see are read');
reset role;
select is((select count(*)::int from pg_policies where schemaname='public' and tablename='team_chat_writers' and cmd<>'SELECT'),0,'no policy lets a Member insert, change or delete a row');
select * from finish();
rollback;
