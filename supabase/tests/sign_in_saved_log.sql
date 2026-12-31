begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #5402: the Activity log's row of a saved sign-in is the server's alone, names the Administrator, the Agent and the site, and has
-- no place for what was typed. PQ Learning: person 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; Alder: 1 Owner.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('54020000-0000-4000-8000-0000000000a1','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Mona',false,'sign-in-log-mona');
create function pg_temp.saved(person uuid,site text,change uuid,c uuid default '10000000-0000-0000-0000-000000000001') returns void language sql as
 $$select public.log_sign_in_saved(c,'54020000-0000-4000-8000-0000000000a1',person,site,change)$$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001"}',true);
select throws_ok($$select public.log_sign_in_saved('10000000-0000-0000-0000-000000000001','54020000-0000-4000-8000-0000000000a1','20000000-0000-0000-0000-000000000001','https://shop.example',gen_random_uuid())$$,
 '42501','permission denied for function log_sign_in_saved','an Administrator writes no row from their own session');
reset role;

select lives_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','https://shop.example:8443','54020000-0000-4000-8000-000000000001')$$,'the server writes it');
select lives_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','https://shop.example:8443','54020000-0000-4000-8000-000000000001')$$,'and may try again');
select results_eq($$select actor_id,subject,agent_id,action,details from public.company_log where source='sign_in'$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'agent','54020000-0000-4000-8000-0000000000a1'::uuid,'agent_sign_in_saved',
  jsonb_build_object('agent_name','Mona','site','https://shop.example:8443','change','54020000-0000-4000-8000-000000000001'::uuid))$$,
 'one row: who, the Agent and the site, and nothing else');

select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000002','https://shop.example',gen_random_uuid())$$,'42501','signInNotAllowed','never a Manager''s');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000003','https://shop.example',gen_random_uuid())$$,'42501','signInNotAllowed','nor a Contributor''s');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000004','https://shop.example',gen_random_uuid())$$,'42501','signInNotAllowed','nor a Viewer''s');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','https://shop.example',gen_random_uuid(),'10000000-0000-0000-0000-000000000002')$$,'22023','signInUnknown','an Agent of another Company is not named');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','https://owner:secret@shop.example',gen_random_uuid())$$,'22023','signInUnknown','an address with a password in it is not a site');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','https://shop.example/login?token=1',gen_random_uuid())$$,'22023','signInUnknown','nor is a page''s whole address');
select throws_ok($$select pg_temp.saved('20000000-0000-0000-0000-000000000001','shop',gen_random_uuid())$$,'22023','signInUnknown','nor are plain words');
select is((select count(*)::int from public.company_log where source='sign_in'),1,'and none of them left a row');
select * from finish();
rollback;
