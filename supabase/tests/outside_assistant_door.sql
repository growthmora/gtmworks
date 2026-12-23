begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #2134 (ADR 0051, item 1): the database's API asks this check before every request. A request with an Outside assistant's
-- token passes only with the key gtmworks's own /mcp sends; a person's own sign-in, a request with none and the server's
-- own pass as before, and no person's role reads the key.
select ok(exists(select 1 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole where r.rolname='authenticator'
 and 'pgrst.db_pre_request=public.check_request'=any(s.setconfig))
 and position('check_outside_assistant()' in pg_get_functiondef('public.check_request()'::regprocedure))>0,'the API asks the check before every request, with the session''s own (#3672)');
select set_config('test.door',(select key from public.outside_assistant_door),true);
set local role authenticated;
select set_config('request.headers','{"accept":"*/*"}',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated"}',true);
select lives_ok('select public.check_outside_assistant()','a person''s own sign-in passes');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated","client_id":""}',true);
select lives_ok('select public.check_outside_assistant()','one that names no client passes');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","role":"authenticated","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok('select public.check_outside_assistant()','42501','outsideAssistantDoor','an assistant''s token with no key is refused');
select set_config('request.headers','{"x-gtmworks-assistant-door":"0000000000000000000000000000000000000000000000000000000000000000"}',true);
select throws_ok('select public.check_outside_assistant()','42501','outsideAssistantDoor','and with another key');
select set_config('request.path','/rpc/outside_assistant_started',true);
select lives_ok('select public.check_outside_assistant()','when its own session began is the one thing it may ask with no key');
select set_config('request.path','/members',true);
select throws_ok('select public.check_outside_assistant()','42501','outsideAssistantDoor','and no other');
select set_config('request.headers',jsonb_build_object('x-gtmworks-assistant-door',current_setting('test.door'))::text,true);
select lives_ok('select public.check_outside_assistant()','with the key /mcp sends, it passes');
select throws_ok('select key from public.outside_assistant_door','42501',null,'a signed-in person cannot read the key');
select throws_ok('select public.outside_assistant_door_key()','42501',null,'nor ask for it');
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select set_config('request.headers','{}',true);
select lives_ok('select public.check_outside_assistant()','a request with no sign-in passes');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select matches(public.outside_assistant_door_key(),'^[0-9a-f]{64}$','the server reads the key');
select * from finish();
rollback;
