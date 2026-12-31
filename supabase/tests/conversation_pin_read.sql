begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
-- A person's pin and unread mark are their own (#1479, B79, B80): kept on their own Conversation's row, which nobody
-- else reads (conversations_read), and written only by the two functions, each for the signed-in person's own rows.
-- PQ Learning's Owner (…01) and Manager (…02); another Company's Member (b1479…01) is in P&Q Consultations (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a1479000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1479000-0000-0000-0000-000000000001','Lead',false,'co-10000000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1479000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1479000-0000-0000-0000-000000000001','Lead','session-om-1479'),
 ('c1479000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1479000-0000-0000-0000-000000000001','Lead','session-md-1479');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b1479000-0000-0000-0000-000000000001','authenticated','authenticated','other-company-1479@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b1479000-0000-0000-0000-000000000001','From another Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b1479000-0000-0000-0000-000000000001','manager');

select isnt((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),null,'a new Conversation starts read');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select array_agg(x) from public.pin_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001','c1479000-0000-0000-0000-000000000002']::uuid[],true) x),
 array['c1479000-0000-0000-0000-000000000001']::uuid[],'its person pins their own Conversation, and not another person''s');
select isnt((select pinned_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),null,'and reads it pinned');
select is((select array_agg(x) from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001','c1479000-0000-0000-0000-000000000002']::uuid[],false,now(),null) x),
 array['c1479000-0000-0000-0000-000000000001']::uuid[],'marks their own unread, and not another person''s');
select is((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),null,'an unread Conversation has no read time');
select throws_ok($$update public.conversations set pinned_at=null, read_at=now()$$,'42501',null,'its person cannot write the row directly');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.conversations where id='c1479000-0000-0000-0000-000000000001'),0,'another Member of the Company does not read the pin or the mark');
select is((select count(*)::int from public.pin_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],false)),0,'nor unpins it');
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now(),null)),0,'nor marks it read');

select set_config('request.jwt.claim.sub','b1479000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now(),null)),0,'a Member of another Company changes nothing');
reset role;
select isnt((select pinned_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),null,'nobody else changed it: it is still pinned');
select is((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),null,'and still unread');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now(),null)),1,'its person reads it again');
-- The Conversation's activity is timed by the server that heard it, a read by the database (#2904): a read covers the
-- reading server's own clock too, so a server whose clock runs ahead of the database's does not leave what was read unread.
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now()+interval '20 seconds',null)),1,'a read from a server whose clock runs ahead');
reset role;
select is((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),now()+interval '20 seconds','is read up to that server''s own time');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now()+interval '1 day',null)),1,'a read from a clock a day ahead');
reset role;
select is((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),now()+interval '1 hour','counts at most an hour past the database''s own time, so a wrong clock never hides a later reply for long');
-- The Conversation's activity is the Engine session's, timed by the Engine's clock (#3028, was #2947): a read takes the
-- activity time its person was shown too, so an Engine whose clock runs ahead of both the web server's and the database's
-- does not leave what was read unread.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.read_conversations('10000000-0000-0000-0000-000000000001',array['c1479000-0000-0000-0000-000000000001']::uuid[],true,now(),array[now()+interval '3 hours']::timestamptz[])),1,'a read of an activity the Engine timed three hours ahead');
reset role;
select is((select read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),now()+interval '3 hours','is read up to the activity its person was shown, ahead of both other clocks');
select ok(not (select (now()+interval '3 hours')>read_at from public.conversations where id='c1479000-0000-0000-0000-000000000001'),'so that activity is not newer than the read');
select ok(not has_function_privilege('anon','public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[])','execute')
 and not has_function_privilege('anon','public.pin_conversations(uuid,uuid[],boolean)','execute'),'nobody signed out pins or marks a Conversation');
select * from finish();
rollback;
