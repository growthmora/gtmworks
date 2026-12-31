begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
-- #2082: who stopped a Turn of an Agent's team chat is one row by the Turn's execution generation, written by gtmworks's server
-- alone through write_team_chat_stop (service role: it takes the Member, who must be an active Member who is not a Viewer, on
-- an Agent they may see) and read through team_chat_stops_since, which names the Member. No signed-in caller writes a row,
-- through the function or the table. PQ Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; another Company's Member
-- (b2082…) reads and writes nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a2082000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f2082000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a2082000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f2082000-0000-0000-0000-000000000002','Nour',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b2082000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-stops-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b2082000-0000-0000-0000-000000000001','From another Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b2082000-0000-0000-0000-000000000001','manager');

-- The server writes.
set local role service_role;
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',3)$$,'the server writes the Owner''s stop of a Turn on the main Agent');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001',1)$$,'and on an Agent hidden from others');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',-1)$$,'22023','teamChatStopInvalid','a generation below zero is refused');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',3)$$,'the Manager who stops the same Turn later writes without error');
select is((select count(*)::int from public.team_chat_stops where agent_id='a2082000-0000-0000-0000-000000000001'),1,'the same Turn is one row');
select is((select name from public.people where id=(select person_id from public.team_chat_stops where agent_id='a2082000-0000-0000-0000-000000000001' and execution_generation=3)),(select name from public.people where id='20000000-0000-0000-0000-000000000001'),'and the first stop keeps its name');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',4)$$,'a Manager''s stop of the next Turn');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002',2)$$,'P0002','teamChatNotFound','is not kept on an Agent hidden from them');
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',5)$$,'a Contributor''s stop is kept');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004',6)$$,'42501','teamChatNotAllowed','a Viewer''s is refused');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','b2082000-0000-0000-0000-000000000001',7)$$,'42501','teamChatNotAllowed','and a Member of another Company''s');
reset role;

-- No signed-in caller writes: not through the function, not through the table.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',9)$$,'42501',null,'a Member cannot call the writing function from the browser');
select throws_ok($$insert into public.team_chat_stops(company_id,agent_id,person_id,execution_generation) values ('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',9)$$,'42501',null,'nor insert a row');
select throws_ok($$update public.team_chat_stops set person_id='20000000-0000-0000-0000-000000000001'$$,'42501',null,'nor change one');
select throws_ok($$delete from public.team_chat_stops$$,'42501',null,'nor delete one');

-- Reads: a Member reads the rows of the Agents they see, with the names; the hidden Agent's rows are for those who see it.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.team_chat_stops),3,'a Viewer reads the rows of the Agents they see');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','2000-01-01')),3,'and the names beside them');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000002','2000-01-01')),0,'but none of the hidden Agent''s');

select set_config('request.jwt.claim.sub','b2082000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.team_chat_stops),0,'a Member of another Company reads no row');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','2000-01-01')),0,'and no name');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.team_chat_stops$$,'42501',null,'a signed-out caller reads nothing');
reset role;

-- A row from another chat that held the same number a minute ago is written over by the new stop.
update public.team_chat_stops set created_at=now()-interval '2 minutes' where agent_id='a2082000-0000-0000-0000-000000000001' and execution_generation=3;
set local role service_role;
select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a2082000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',3);
reset role;
select is((select person_id from public.team_chat_stops where agent_id='a2082000-0000-0000-0000-000000000001' and execution_generation=3),'20000000-0000-0000-0000-000000000003'::uuid,'a row older than a minute is written over by the new stop');
select * from finish();
rollback;
