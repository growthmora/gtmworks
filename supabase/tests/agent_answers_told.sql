begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
-- #5081: whom an Agent's answer is told to, on which of their browsers, and the person's own switch. Company 1: …01 is its
-- Administrator, …02 a Manager, …04 a Viewer.
create function pg_temp.person(p uuid) returns void language plpgsql as $$
begin perform set_config('role','authenticated',true); perform set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true); end $$;
create function pg_temp.worker() returns void language plpgsql as $$
begin perform set_config('role','service_role',true); perform set_config('request.jwt.claims','{"role":"service_role"}',true); end $$;
create function pg_temp.owner() returns void language plpgsql as $$ begin perform set_config('role','postgres',true); end $$;
insert into public.hermes_agents(id,company_id,name,profile) values
 ('5081aaaa-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','Layla','ag-5081aaaa000040008000000000000001');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','5081aaaa-0000-4000-8000-000000000001') on conflict do nothing;
delete from public.member_agent_access where agent_id='5081aaaa-0000-4000-8000-000000000001' and person_id='20000000-0000-0000-0000-000000000004';
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('5081bbbb-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','5081aaaa-0000-4000-8000-000000000001','Layla');
delete from public.push_subscriptions;
create function pg_temp.told(p int,talk uuid default null,c int default 1) returns jsonb language sql as $$
 select public.agent_answer_browsers(('10000000-0000-0000-0000-00000000000'||c)::uuid,('20000000-0000-0000-0000-00000000000'||p)::uuid,'5081aaaa-0000-4000-8000-000000000001',talk) $$;
create function pg_temp.at(told jsonb) returns text language sql as $$
 select coalesce(string_agg(split_part(b->>'endpoint','/',4),' ' order by b->>'endpoint'),'') from jsonb_array_elements(told->'browsers') b $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.worker();
select public.keep_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','https://push.example.com/'||address,repeat('A',87),repeat('B',22),false,null) from unnest(array['laptop','phone']) address;
select public.keep_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','https://push.example.com/admin',repeat('A',87),repeat('B',22),false,null);
select public.keep_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','https://push.example.com/viewer',repeat('A',87),repeat('B',22),false,null);

select is(pg_temp.at(pg_temp.told(2)),'laptop phone','every browser the person turned on, and nobody else''s');
select is(pg_temp.told(2)->>'agent','Layla','with the Agent''s name of now');
select is(pg_temp.told(2)->>'slug',(select slug from public.companies where id='10000000-0000-0000-0000-000000000001'),'and the Company''s address');
select is(pg_temp.told(2)->'answers','true'::jsonb,'a Member who writes may answer the Agent');
select is((select array_agg(key order by key) from jsonb_object_keys((pg_temp.told(2)->'browsers')->0) key),'{auth,endpoint,made,p256dh,person}','each as a push needs it');
select is(pg_temp.at(pg_temp.told(2,'5081bbbb-0000-4000-8000-000000000001')),'laptop phone','their own Conversation''s too');
select is(pg_temp.at(pg_temp.told(1,'5081bbbb-0000-4000-8000-000000000001')),'admin','and an Administrator who wrote in it');
select is(pg_temp.told(2,'5081bbbb-0000-4000-8000-000000000009'),null,'a Conversation that is gone is told to nobody');
select is(pg_temp.told(2,null,2),null,'nor an Agent of another Company');

-- A person who can no longer see the Agent, or was removed.
select is(pg_temp.told(4),null,'one who does not see the Agent gets none');
select pg_temp.owner(); insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','5081aaaa-0000-4000-8000-000000000001'); select pg_temp.worker();
select is(pg_temp.told(4)->'answers','false'::jsonb,'a Viewer who sees it may not answer it');
select is(pg_temp.told(4,'5081bbbb-0000-4000-8000-000000000001'),null,'and is told nothing of a Conversation they cannot open');
select pg_temp.owner(); delete from public.member_agent_access where person_id='20000000-0000-0000-0000-000000000002' and agent_id='5081aaaa-0000-4000-8000-000000000001'; select pg_temp.worker();
select is(pg_temp.told(2),null,'the Agent hidden from them, they get none from then on');
select pg_temp.owner(); insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','5081aaaa-0000-4000-8000-000000000001');
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002'; select pg_temp.worker();
select is(pg_temp.told(2),null,'removed from the Company, none');
select pg_temp.owner(); update public.members set removed_at=null where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';

-- The switch: on until they turn it off, theirs alone, and nothing else goes with it.
select is((select answers_told from public.people where id='20000000-0000-0000-0000-000000000002'),true,'on for everyone from the start');
select pg_temp.person('20000000-0000-0000-0000-000000000002');
select is(public.set_answers_told(false),false,'a person turns it off');
select is(public.has_push_subscription('10000000-0000-0000-0000-000000000001'),true,'their browsers stay on');
select pg_temp.worker();
select is(pg_temp.told(2),null,'and no answer is told to any of them');
select is(pg_temp.at(pg_temp.told(1)),'admin','another person''s are');
select pg_temp.person('20000000-0000-0000-0000-000000000002');
select is(public.set_answers_told(true),true,'and on again');
select throws_ok($$select public.agent_answer_browsers('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','5081aaaa-0000-4000-8000-000000000001',null)$$,'42501',null,'no person reads whose browsers are where');
select set_config('role','anon',true);
select throws_ok('select public.set_answers_told(false)','42501',null,'nor sets a switch signed out');
select pg_temp.worker();
select throws_ok('select public.set_answers_told(false)','42501',null,'nor does the server for them');
select is(pg_temp.at(pg_temp.told(2)),'laptop phone','told again');
select * from finish();
rollback;
