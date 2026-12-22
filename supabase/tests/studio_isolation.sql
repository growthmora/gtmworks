begin;
create extension if not exists pgtap with schema extensions;
select plan(32);
-- The Brand, the Studio and the figures at the database (lab, 99201 to 99206). Their tables answer no one directly
-- (company_isolation.sql); these are the functions people come in by. Aleem's Administrator, a Member of no other Company,
-- reads and changes nothing of RS Learning's, not even by naming its post inside their own Company; a Viewer reads and
-- writes nothing; a Contributor writes and approves nothing; an Agent's way in approves nothing at all.
insert into auth.users(id,email) values ('e9920000-0000-0000-0000-000000000001','studio-outsider@example.com');
insert into public.people(id,name) values ('e9920000-0000-0000-0000-000000000001','Outsider') on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','e9920000-0000-0000-0000-000000000001','owner');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('e9920000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-000000000001','e9920000-0000-0000-0000-0000000000c1','Copywriter',false,'ag-studio-isolation');
insert into public.brand_versions(company_id,version,kit) values ('10000000-0000-0000-0000-000000000001',1,'{"tone":"Ours alone"}');
insert into public.posts(id,company_id,content,status) values
 ('e9920000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','{"title":"Not out yet"}','review'),
 ('e9920000-0000-0000-0000-0000000000b2','10000000-0000-0000-0000-000000000001','{"title":"A first draft"}','draft');
insert into public.results(company_id,day,channel,spend,keep_id) values ('10000000-0000-0000-0000-000000000001','2026-12-01','instagram',4200,'e9920000-0000-0000-0000-0000000000d1');
insert into public.result_keeps(id,company_id,source,rows,first_day,last_day,before) values ('e9920000-0000-0000-0000-0000000000d1','10000000-0000-0000-0000-000000000001','typed',1,'2026-12-01','2026-12-01','[]');
create temp view rs as select '10000000-0000-0000-0000-000000000001'::uuid as id, 'e9920000-0000-0000-0000-0000000000b1'::uuid as post, 'e9920000-0000-0000-0000-0000000000b2'::uuid as draft;
grant select on rs to authenticated, anon, service_role;

-- Another Company's Administrator.
set local role authenticated;
select set_config('request.jwt.claim.sub','e9920000-0000-0000-0000-000000000001',true);
select is(public.brand_read((select id from rs)),null,'an outsider reads no Brand');
select is(public.brand_history((select id from rs)),null,'nor its versions');
select is(public.posts_read((select id from rs)),null,'nor a post');
select is(public.post_history((select id from rs),(select post from rs)),null,'nor what happened to one');
select is(public.post_history('10000000-0000-0000-0000-000000000003',(select post from rs)),'[]'::jsonb,'nor by asking inside their own Company');
select is(public.results_read((select id from rs),null),null,'nor a figure');
select is((select count(*)::int from public.posts_waiting((select id from rs))),0,'nor what waits there');
select is(public.today_read('rs-learning'),null,'nor Today, by its address');
select is(public.today_read('aleem')->>'company','10000000-0000-0000-0000-000000000003','while their own Today is theirs');
select throws_ok($$select public.brand_save((select id from rs),'{}',1)$$,'42501','brandNotAllowed','an outsider saves no Brand');
select throws_ok($$select public.post_save((select id from rs),gen_random_uuid(),'{}',null,0)$$,'42501','postNotAllowed','nor a post');
select throws_ok($$select public.post_act((select id from rs),(select post from rs),'approve')$$,'42501','postNotAllowed','nor approves one');
select throws_ok($$select public.post_act('10000000-0000-0000-0000-000000000003',(select post from rs),'approve')$$,'42501','postNotAllowed','nor by naming it inside their own Company');
select throws_ok($$select public.post_save('10000000-0000-0000-0000-000000000003',(select post from rs),'{"title":"Taken"}',null,1)$$,null,null,'nor writes over it from there');
select throws_ok($$select public.post_count('10000000-0000-0000-0000-000000000003',(select post from rs),'{}')$$,'22023','postMoved','nor counts it');
select throws_ok($$select public.results_save((select id from rs),'typed',gen_random_uuid(),'[]','')$$,'42501','resultsNotAllowed','nor keeps a figure');
select throws_ok($$select public.results_undo('10000000-0000-0000-0000-000000000003','e9920000-0000-0000-0000-0000000000d1')$$,null,null,'nor takes one back');
select throws_ok($$select public.agent_post_act((select id from rs),'e9920000-0000-0000-0000-0000000000a1',(select post from rs),'send',null)$$,'42501',null,'an Agent''s way in is the server''s alone');
select throws_ok($$select public.brand_of((select id from rs))$$,'42501',null,'and so is the Brand it reads');

-- A Viewer of the Company reads, and writes nothing.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.brand_read((select id from rs))->'kit'->>'tone','Ours alone','a Viewer reads the Brand');
select is(jsonb_array_length(public.posts_read((select id from rs))->'posts'),2,'and the posts');
select throws_ok($$select public.post_save((select id from rs),gen_random_uuid(),'{}',null,0)$$,'42501','postNotAllowed','a Viewer writes no post');
select throws_ok($$select public.post_act((select id from rs),(select post from rs),'note','Hello')$$,'42501','postNotAllowed','nor a note on one');

-- A Contributor writes and sends; deciding is a Manager's.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.post_act((select id from rs),(select draft from rs),'send')$$,'a Contributor sends a draft for review');
select throws_ok($$select public.post_act((select id from rs),(select draft from rs),'approve')$$,'42501','postNotAllowed','a Contributor approves nothing');
select throws_ok($$select public.post_act((select id from rs),(select draft from rs),'changes','No')$$,'42501','postNotAllowed','nor sends one back');
select throws_ok($$select public.post_act((select id from rs),(select draft from rs),'publish')$$,'22023','postMoved','and nothing unapproved is published');
select throws_ok($$select public.brand_save((select id from rs),'{}',1)$$,'42501','brandNotAllowed','nor is the Brand theirs to save');

-- An Agent, through the server: it writes and sends, and never decides.
set local role service_role;
select throws_ok($$select public.agent_post_act((select id from rs),'e9920000-0000-0000-0000-0000000000a1',(select post from rs),'approve',null)$$,'42501','postNotAllowed','an Agent approves nothing');
select throws_ok($$select public.agent_post_act((select id from rs),'e9920000-0000-0000-0000-0000000000a1',(select post from rs),'publish',null)$$,'42501','postNotAllowed','nor publishes');
select throws_ok($$select public.agent_post_save('10000000-0000-0000-0000-000000000003','e9920000-0000-0000-0000-0000000000a1',gen_random_uuid(),'{}',null,0)$$,'42501','postNotAllowed','nor writes in another Company');

-- Nobody.
set local role anon;
select throws_ok($$select public.posts_read((select id from rs))$$,'42501',null,'who is not signed in reaches none of it');
select * from finish();
rollback;
