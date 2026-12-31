begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #5403: the Activity log's row of a saved sign-in changed in Settings is the server's alone, names the Administrator, the act and the
-- site, and has no place for the name or the password. PQ Learning: person 1 Owner, 2 Manager, 3 Contributor, 4 Viewer.
create function pg_temp.done(person uuid,act text,site text,change uuid default gen_random_uuid(),c uuid default '10000000-0000-0000-0000-000000000001') returns void language sql as
 $$select public.log_sign_in_change(c,person,act,site,change)$$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001"}',true);
select throws_ok($$select public.log_sign_in_change('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','added','https://shop.example',gen_random_uuid())$$,
 '42501','permission denied for function log_sign_in_change','an Administrator writes no row from their own session');
reset role;

select lives_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','added','https://shop.example:8443','54030000-0000-4000-8000-000000000001')$$,'the server writes it');
select lives_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','added','https://shop.example:8443','54030000-0000-4000-8000-000000000001')$$,'and may try again');
select lives_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','removed','https://shop.example:8443','54030000-0000-4000-8000-000000000002')$$,'another act is another row');
select results_eq($$select actor_id,subject,agent_id,action,details from public.company_log where source='sign_in' order by id$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'company',null::uuid,'sign_in_added',jsonb_build_object('site','https://shop.example:8443','change','54030000-0000-4000-8000-000000000001'::uuid)),
  ('20000000-0000-0000-0000-000000000001'::uuid,'company',null::uuid,'sign_in_removed',jsonb_build_object('site','https://shop.example:8443','change','54030000-0000-4000-8000-000000000002'::uuid))$$,
 'who, the act and the site, and nothing else');

select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000002','added','https://shop.example')$$,'42501','signInNotAllowed','never a Manager''s');
select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000003','added','https://shop.example')$$,'42501','signInNotAllowed','nor a Contributor''s');
select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000004','added','https://shop.example')$$,'42501','signInNotAllowed','nor a Viewer''s');
select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','copied','https://shop.example')$$,'22023','signInUnknown','only the three acts there are');
select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','added','https://owner:secret@shop.example')$$,'22023','signInUnknown','an address with a password in it is not a site');
select throws_ok($$select pg_temp.done('20000000-0000-0000-0000-000000000001','added','https://shop.example/login?token=1')$$,'22023','signInUnknown','nor is a page''s whole address');
select is((select count(*)::int from public.company_log where source='sign_in'),2,'and none of them left a row');
select * from finish();
rollback;
