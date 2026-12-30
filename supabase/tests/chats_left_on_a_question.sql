begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #5560: which reply a person marked as not needed is kept on their own Conversation, and only they read or write it.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5560000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','e5560000-0000-4000-8000-000000000001','Nora',false,'nora-left');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5560000-0000-4000-8000-000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c5560000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5560000-0000-4000-8000-000000000001','Nora','left-1'),
 ('c5560000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5560000-0000-4000-8000-000000000001','Nora','left-2');
create function pg_temp.act_as(n int) returns void language sql as $$
 select set_config('request.jwt.claims','{"aal":"aal1"}',true),set_config('request.jwt.claim.sub','20000000-0000-0000-0000-00000000000'||n,true) $$;
create function pg_temp.known(n int) returns jsonb language plpgsql as $$ declare got jsonb; begin
 perform pg_temp.act_as(n); set local role authenticated; got := public.chats_left_known('10000000-0000-0000-0000-000000000001'); reset role; return got; end $$;
create function pg_temp.mark(n int, chat int, message bigint) returns boolean language plpgsql as $$ declare got boolean; begin
 perform pg_temp.act_as(n); set local role authenticated;
 got := public.chat_question_not_needed('10000000-0000-0000-0000-000000000001',('c5560000-0000-4000-8000-00000000000'||chat)::uuid,message); reset role; return got; end $$;

select is(pg_temp.known(3),'{}'::jsonb,'nothing is known of a chat nobody marked');
select is(pg_temp.mark(1,1,41),false,'an Administrator marks no one else''s chat'); select is(pg_temp.mark(2,1,41),false,'nor does another Member');
select is(pg_temp.mark(3,1,41),true,'its person marks their own');
select is(pg_temp.known(3),'{"c5560000-0000-4000-8000-000000000001":{"not_needed":41,"kept":false}}'::jsonb,'and reads which reply it was');
select is(pg_temp.known(1),'{}'::jsonb,'an Administrator reads none of it');
select pg_temp.mark(3,1,42);
select is(pg_temp.known(3)->'c5560000-0000-4000-8000-000000000001'->>'not_needed','42','a later reply takes its place');
insert into public.agent_questions(company_id,person_id,agent_id,conversation_id,key,question,answers,pick,reason,snoozed_until) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5560000-0000-4000-8000-000000000001','c5560000-0000-4000-8000-000000000002','left-key-1','Which one?','{a,b}','a','because',now()+interval '1 day');
select is(pg_temp.known(3)->'c5560000-0000-4000-8000-000000000002','{"not_needed":null,"kept":true}'::jsonb,'a kept question stands for its chat, put off too');
update public.agent_questions set state='withdrawn',why='not now',ended_at=now() where key='left-key-1';
select is(pg_temp.known(3)->'c5560000-0000-4000-8000-000000000002',null,'and no longer once it ended');
select pg_temp.act_as(3); set local role authenticated;
select throws_ok($$update public.conversations set question_not_needed=1$$,'42501',null,'nobody writes the row directly'); reset role;
update public.members set removed_at=now() where person_id='20000000-0000-0000-0000-000000000003' and company_id='10000000-0000-0000-0000-000000000001';
select is(pg_temp.known(3),'{}'::jsonb,'a removed Member reads none'); select is(pg_temp.mark(3,1,43),false,'and marks none');
select * from finish();
rollback;
