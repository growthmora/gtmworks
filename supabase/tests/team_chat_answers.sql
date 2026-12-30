begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
-- #2083: who answered an Agent's question or Permission request in its team chat is one row by the Engine's id of the prompt,
-- written by gtmworks's server alone through write_team_chat_answer (service role: it takes the Member, who must be an active
-- Member who is not a Viewer, on an Agent they may see) and read through team_chat_answers_of, which names the Member. No
-- signed-in caller writes a row, through the function or the table. PQ Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer;
-- another Company's Member (b2083…) reads and writes nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a2083000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f2083000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a2083000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f2083000-0000-0000-0000-000000000002','Nour',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b2083000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-answers-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b2083000-0000-0000-0000-000000000001','From another Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b2083000-0000-0000-0000-000000000001','manager');

-- The server writes.
set local role service_role;
select lives_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','6483cea2b7')$$,'the server writes the Owner''s answer to a prompt on the main Agent');
select lives_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','aa11')$$,'and on an Agent hidden from others');
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','not an id')$$,'22023','teamChatAnswerInvalid','a prompt id that is words is refused');
select lives_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','6483cea2b7')$$,'the Manager who answers the same prompt later writes without error');
select is((select count(*)::int from public.team_chat_answers where agent_id='a2083000-0000-0000-0000-000000000001'),1,'the same prompt is one row');
select is((select person_id from public.team_chat_answers where agent_id='a2083000-0000-0000-0000-000000000001' and prompt_id='6483cea2b7'),'20000000-0000-0000-0000-000000000001'::uuid,'and the first answer keeps its name');
select lives_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','bb22')$$,'a Manager''s answer to the next prompt');
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','cc33')$$,'P0002','teamChatNotFound','is not kept on an Agent hidden from them');
select lives_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','dd44')$$,'a Contributor''s answer is kept');
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','ee55')$$,'42501','teamChatNotAllowed','a Viewer''s is refused');
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','b2083000-0000-0000-0000-000000000001','ff66')$$,'42501','teamChatNotAllowed','and a Member of another Company''s');
reset role;

-- No signed-in caller writes: not through the function, not through the table.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gg77')$$,'42501',null,'a Member cannot call the writing function from the browser');
select throws_ok($$insert into public.team_chat_answers(company_id,agent_id,person_id,prompt_id) values ('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gg77')$$,'42501',null,'nor insert a row');
select throws_ok($$update public.team_chat_answers set person_id='20000000-0000-0000-0000-000000000001'$$,'42501',null,'nor change one');
select throws_ok($$delete from public.team_chat_answers$$,'42501',null,'nor delete one');

-- Reads: a Member reads the rows of the Agents they see, with the names; the hidden Agent's rows are for those who see it.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.team_chat_answers),3,'a Viewer reads the rows of the Agents they see');
select is((select name from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001',array['6483cea2b7'])),(select name from public.people where id='20000000-0000-0000-0000-000000000001'),'and the name of who answered each');
select is((select count(*)::int from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000002',array['aa11'])),0,'but none of the hidden Agent''s');
-- #2911 (#2834): since a moment, as a past Turn's cards are named by the moment.
select is((select count(*)::int from public.team_chat_answers_since('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','2000-01-01')),3,'and who answered each since a moment, with the names');
select is((select count(*)::int from public.team_chat_answers_since('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000002','2000-01-01')),0,'but none of the hidden Agent''s since then either');

select set_config('request.jwt.claim.sub','b2083000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.team_chat_answers),0,'a Member of another Company reads no row');
select is((select count(*)::int from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001',array['6483cea2b7','bb22','dd44'])),0,'and no name');
select is((select count(*)::int from public.team_chat_answers_since('10000000-0000-0000-0000-000000000001','a2083000-0000-0000-0000-000000000001','2000-01-01')),0,'nor any since a moment');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.team_chat_answers$$,'42501',null,'a signed-out caller reads nothing');
reset role;
select * from finish();
rollback;
