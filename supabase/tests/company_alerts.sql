begin;
create extension if not exists pgtap with schema extensions;
select plan(30);
-- #4438: an alert for a Company's Administrators. The worker raises one per fault and ends it with the fault; only an
-- Administrator of that Company reads it, and reading one never ends it. Company 1: …01 is its Administrator, …02 a Manager,
-- …05 a Contributor and …04 a Viewer there; a second Administrator and Company 2's own are made here.
create function pg_temp.person(p uuid) returns void language plpgsql as $$
begin perform set_config('role','authenticated',true); perform set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true); end $$;
create function pg_temp.worker() returns void language plpgsql as $$
begin perform set_config('role','service_role',true); perform set_config('request.jwt.claims','{"role":"service_role"}',true); end $$;
create function pg_temp.owner() returns void language plpgsql as $$ begin perform set_config('role','postgres',true); end $$;
grant execute on all functions in schema pg_temp to public;
insert into auth.users(id,email) values ('4438aaaa-0000-4000-8000-000000000005','elsewhere-4438@example.com'),('4438aaaa-0000-4000-8000-000000000006','second-4438@example.com');
insert into public.people(id,name) select id,'Person' from auth.users where email like '%-4438@example.com' on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000000002','4438aaaa-0000-4000-8000-000000000005','owner'),
 ('10000000-0000-0000-0000-000000000001','4438aaaa-0000-4000-8000-000000000006','owner');
update public.companies set engine_id=null;

select pg_temp.worker();
create temp table raised(n int,id uuid); grant all on raised to public;
insert into raised select 1,* from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"quota","names":["ChatGPT"]}]','{}');
select is((select count(*)::int from raised),1,'a fault raises an alert');
select is((select count(*)::int from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"quota","names":["ChatGPT"]}]','{}')),0,'and raises no second one while it lasts');
select is((select count(*)::int from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"signed_out","names":["ChatGPT","ChatGPT 2"]}]','{}')),0,'its words can change without a new alert');
select is((select count(*)::int from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"anthropic","reason":"quota","names":["Claude"]}]','{}')),1,'another fault is another alert');
select is((select count(*)::int from public.company_alerts_work()),0,'the worker is given no Company without an Engine');

select pg_temp.person('20000000-0000-0000-0000-000000000001');
select results_eq($$select kind,subject,reason,names,read from public.administrator_alerts('10000000-0000-0000-0000-000000000001') order by subject desc$$,
 $$values ('ai_account','openai-codex','signed_out','{ChatGPT,"ChatGPT 2"}'::text[],false),('ai_account','anthropic','quota','{Claude}'::text[],false)$$,'the Administrator is told of both');
select lives_ok($$select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',(select id from raised),true)$$,'and marks one read');
select is((select read from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where subject='openai-codex'),true,'which stays, read');
select is((select read from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where subject='anthropic'),false,'the other is not');
select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',null,true);
select is((select count(*)::int from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where read),2,'every one marked at once stays too');
select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',(select id from raised),false);
select is((select read from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where subject='openai-codex'),false,'and one can be marked unread');
select pg_temp.person('4438aaaa-0000-4000-8000-000000000006');
select is((select count(*)::int from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where not read),2,'another Administrator''s reading is their own');

select pg_temp.person('20000000-0000-0000-0000-000000000002');
select throws_ok($$select public.administrator_alerts('10000000-0000-0000-0000-000000000001')$$,'42501','alertsNotAllowed','a Manager gets nothing');
select throws_ok($$select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',null,true)$$,'42501','alertsNotAllowed','and marks nothing');
select pg_temp.person('20000000-0000-0000-0000-000000000005');
select throws_ok($$select public.administrator_alerts('10000000-0000-0000-0000-000000000001')$$,'42501','alertsNotAllowed','a Contributor gets nothing');
select throws_ok($$select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',null,true)$$,'42501','alertsNotAllowed','and marks nothing');
select pg_temp.person('20000000-0000-0000-0000-000000000004');
select throws_ok($$select public.administrator_alerts('10000000-0000-0000-0000-000000000001')$$,'42501','alertsNotAllowed','a Viewer gets nothing');
select throws_ok($$select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000001',null,true)$$,'42501','alertsNotAllowed','and marks nothing');
select throws_ok('select * from public.company_alerts','42501',null,'no Role reads the table itself');
select throws_ok('select * from public.company_alerts_work()','42501',null,'nor what the worker reads');
select throws_ok($$select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[]','{}')$$,'42501',null,'nor raises an alert');
select pg_temp.person('4438aaaa-0000-4000-8000-000000000005');
select throws_ok($$select public.administrator_alerts('10000000-0000-0000-0000-000000000001')$$,'42501','alertsNotAllowed','another Company''s Administrator gets nothing of this one');
select is((select count(*)::int from public.administrator_alerts('10000000-0000-0000-0000-000000000002')),0,'and finds none in their own');
select lives_ok($$select public.mark_administrator_alerts('10000000-0000-0000-0000-000000000002',(select id from raised),true)$$,'an alert of another Company named under one''s own');
select pg_temp.owner();
select is((select count(*)::int from public.company_alert_reads where person_id='4438aaaa-0000-4000-8000-000000000005'),0,'is not marked');

select pg_temp.worker();
insert into raised select 2,* from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[]','{openai-codex}');
select is((select count(*)::int from raised where n=2),0,'an alert ended raises none');
select pg_temp.person('20000000-0000-0000-0000-000000000001');
select results_eq($$select subject from public.administrator_alerts('10000000-0000-0000-0000-000000000001')$$,$$values ('anthropic')$$,'it goes with its fault, the other stays');
select pg_temp.worker();
insert into raised select 3,* from public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"quota","names":["ChatGPT"]}]','{}');
select is((select count(*)::int from raised where n=3 and id<>(select id from raised where n=1)),1,'the same fault later is a new alert');
select pg_temp.person('20000000-0000-0000-0000-000000000001');
select is((select read from public.administrator_alerts('10000000-0000-0000-0000-000000000001') where subject='openai-codex'),false,'which nobody has read');
select pg_temp.owner();
-- A Company with an Engine is the worker's, with its switches and its open alerts.
insert into public.company_engines(id,address,key_encrypted) values ('4438aaaa-0000-4000-8000-0000000000e1','http://127.0.0.1:8642','test');
update public.companies set engine_id='4438aaaa-0000-4000-8000-0000000000e1' where id='10000000-0000-0000-0000-000000000001';
select pg_temp.worker();
-- Raised in one transaction, the two share a time, so they are compared by their subject.
select results_eq($$select company_id,ai_on,(select jsonb_agg(one order by one->>'subject') from jsonb_array_elements(alerts) one) from public.company_alerts_work()$$,
 $$values ('10000000-0000-0000-0000-000000000001'::uuid,true,'[{"kind":"ai_account","names":["Claude"],"reason":"quota","subject":"anthropic"},{"kind":"ai_account","names":["ChatGPT"],"reason":"quota","subject":"openai-codex"}]'::jsonb)$$,
 'the worker is given each Company with an Engine and its open alerts');
select pg_temp.owner();
select * from finish(); rollback;
