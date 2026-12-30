begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #4988: at a rate limit's reset the server reads what the Company's switched-on Providers offer with no Member's session: the
-- same profiles, shared space and switches a Member's own reads answer, and nobody signed in may ask it.
insert into public.companies(id,slug,name) values
 ('10000000-0000-0000-0000-000000004988','model-access','Access Co'),('10000000-0000-0000-0000-000000004989','model-access-2','Other Co');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000004988','20000000-0000-0000-0000-000000000001','owner');
insert into public.hermes_agents(id,company_id,connection_id,name,profile,is_default) values
 ('f4988000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000004988',gen_random_uuid(),'Lead','co-10000000000000000000000000004988',true),
 ('f4988000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000004988',gen_random_uuid(),'Copy','ag-f4988000000000000000000000000002',false);
insert into public.company_profiles(company_id,profile) values ('10000000-0000-0000-0000-000000004988','co-10000000000000000000000000004988') on conflict do nothing;
insert into public.company_shared_spaces(company_id,folder) values ('10000000-0000-0000-0000-000000004988','/work/access') on conflict do nothing;
insert into public.provider_order(company_id,provider,account,enabled) values
 ('10000000-0000-0000-0000-000000004988','openai-codex','61b59d',true),('10000000-0000-0000-0000-000000004989','anthropic','key',false);
create function pg_temp.access() returns jsonb language sql as $$ select public.company_model_access('10000000-0000-0000-0000-000000004988') $$;
create temp table member_read(profile text,profiles text[],space text);
grant all on member_read to authenticated;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
insert into member_read select t.profile,t.profiles,(select k.profile from public.company_key_profiles('10000000-0000-0000-0000-000000004988') k where k.kind='space')
 from public.company_engine_target('10000000-0000-0000-0000-000000004988') t;
select throws_ok($$select public.company_model_access('10000000-0000-0000-0000-000000004988')$$,'42501',null,'a signed-in person cannot ask it');
reset role;

select is((select jsonb_build_object('profile',profile,'profiles',profiles,'space',space) from member_read),pg_temp.access()-'order','the server reads the profiles and the shared space a Member reads');
select is(pg_temp.access()->'profiles','["co-10000000000000000000000000004988","ag-f4988000000000000000000000000002"]'::jsonb,'the Company''s own profile first, then its Agents''');
select is(pg_temp.access()->'order','[{"provider":"openai-codex","account":"61b59d","place":null,"enabled":true}]'::jsonb,'its own Providers'' switches and no other Company''s');
update public.provider_order set enabled=false where company_id='10000000-0000-0000-0000-000000004988';
select is(pg_temp.access()#>>'{order,0,enabled}','false','a Provider switched off since reads as off');
delete from public.company_profiles where company_id='10000000-0000-0000-0000-000000004988';
select is(pg_temp.access()->>'space',null,'and with no profile of its own yet, a Company has no shared space to read, as for a Member');
set local role service_role;
select isnt(public.company_model_access('10000000-0000-0000-0000-000000004988'),null,'the server''s own client may ask it');
reset role;
select * from finish();
rollback;
