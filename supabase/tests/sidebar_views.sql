begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #3426: each person's sidebar view in a Company is one row, written by set_sidebar_view and read by sidebar_view_kept
-- (since the cutover of #3489, #3500), each as the signed-in Member for their own row only; a Viewer keeps theirs too, null puts the default back, and a Member of
-- another Company keeps or reads nothing here. RS Learning: 1 Owner, 4 Viewer; b3426… is a Member of the second Company.
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b3426000-0000-0000-0000-000000000001','authenticated','authenticated','sidebar-view-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b3426000-0000-0000-0000-000000000001','Other Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b3426000-0000-0000-0000-000000000001','manager');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),'{"view":{},"revision":0}'::jsonb,'no view kept: the default read, and the sidebar draws it');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"name"}}',0)->>'kept','true','the Owner keeps their view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')->'view','{"conversations":{"sort":"name"}}'::jsonb,'and reads it back');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"created"}}',1)->>'kept','true','a later choice replaces it');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,sort}','created','one row per person and Company');
select throws_ok($$select count(*) from public.sidebar_views$$,'42501',null,'no Member reads the table itself');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')->'view','{}'::jsonb,'a Viewer reads nobody else''s view');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"sections":{"hidden":["more"]}}',0)->>'kept','true','and keeps their own');

select set_config('request.jwt.claim.sub','b3426000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{}',0),null,'a Member of another Company keeps nothing here');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),null,'and reads nothing here');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',null,2)->>'kept','true','Reset view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')->'view','{}'::jsonb,'puts the default back');
reset role;
select * from finish();
rollback;
