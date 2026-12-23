begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #3672 (ADR 0069): the database's API asks this before each request. A sign-in whose session is still there passes; one
-- signed out, on this device or every one, ended by a password link, past its end, or naming another person's session, is
-- refused as signed out. The question whether the session is there is always answered, and the server's own requests and
-- those with no sign-in name no session.
insert into auth.sessions(id,user_id,created_at,updated_at) values ('e3672000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000004',now(),now()),('e3672000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003',now(),now());
create function pg_temp.signed(person text,session text) returns void language sql as $$ select set_config('request.jwt.claims',jsonb_build_object('sub',person,'role','authenticated','session_id',session)::text,true) $$;
grant execute on function pg_temp.signed(text,text) to authenticated, anon, service_role;
select set_config('request.headers','{}',true),set_config('request.path','/members',true);
set local role authenticated;
select pg_temp.signed('20000000-0000-0000-0000-000000000004','e3672000-0000-4000-8000-000000000001');
select lives_ok('select public.check_request()','a sign-in whose session is there passes');
select pg_temp.signed('20000000-0000-0000-0000-000000000004','e3672000-0000-4000-8000-000000000002');
select throws_ok('select public.check_request()','PT401','sessionEnded','one naming another person''s session does not');
select pg_temp.signed('20000000-0000-0000-0000-000000000004','e3672000-0000-4000-8000-000000000009');
select throws_ok('select public.check_request()','PT401','sessionEnded','nor one whose session is gone');
select set_config('request.path','/rpc/session_person',true);
select lives_ok('select public.check_request()','which may still ask whether it is there');
select is(public.session_person(),null,'and is told it is no one''s');
select set_config('request.path','/members',true);
reset role;
update auth.sessions set not_after=now()-interval '1 minute' where id='e3672000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.signed('20000000-0000-0000-0000-000000000004','e3672000-0000-4000-8000-000000000001');
select throws_ok('select public.check_request()','PT401','sessionEnded','one past its end is refused');
reset role;
update auth.sessions set not_after=null where id='e3672000-0000-4000-8000-000000000001';
delete from auth.sessions where user_id='20000000-0000-0000-0000-000000000004';
set local role authenticated;
select throws_ok('select public.check_request()','PT401','sessionEnded','and one signed out on every device at once');
select pg_temp.signed('20000000-0000-0000-0000-000000000003','e3672000-0000-4000-8000-000000000002');
select lives_ok('select public.check_request()','while another person''s goes on');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select lives_ok('select public.check_request()','the server''s own request names no session');
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select lives_ok('select public.check_request()','nor does one with no sign-in');
select set_config('request.jwt.claims','',true);
select lives_ok('select public.check_request()','nor one with no claims at all');
select * from finish();
rollback;
