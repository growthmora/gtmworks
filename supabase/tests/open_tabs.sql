begin;
create extension if not exists pgtap with schema extensions;
select plan(29);
-- #5795: the tabs a person has open in a Company are one row of addresses, read and written as the signed-in Member for their
-- own alone: no other person reads it, an Administrator included; a write is taken only over the revision it was made on;
-- nothing but an address is kept; and it goes with the person's place. PQ Learning: 1 Owner, 2 Manager, 4 Viewer.
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b5795000-0000-0000-0000-000000000001','authenticated','authenticated','open-tabs-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b5795000-0000-0000-0000-000000000001','Other Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b5795000-0000-0000-0000-000000000001','owner');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
-- The Viewer's tabs, so the readers after them are an Administrator and a Manager.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.open_tabs_kept('10000000-0000-0000-0000-000000000001'),'{"revision":null,"tabs":[],"past":[]}'::jsonb,'none kept yet');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001',null,'d5795000-0000-4000-8000-000000000001',array['chat','work/kanban?board=default'])->>'revision','d5795000-0000-4000-8000-000000000001','a Viewer''s first write is taken');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001',null,'d5795000-0000-4000-8000-000000000002',array['chat'])->'tabs','["chat","work/kanban?board=default"]'::jsonb,'a second first write, from another device, is answered with what is kept');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000001','d5795000-0000-4000-8000-000000000003',
 array['work/kanban?board=default','chat?new=agent','chat','team/c5795000-0000-4000-8000-000000000001','conversations/c5795000-0000-4000-8000-000000000002','plan/b/c5795000-0000-4000-8000-000000000003','work/whiteboards/c5795000-0000-4000-8000-000000000004','chat/c5795000-0000-4000-8000-000000000001?project=p_1'])->>'revision','d5795000-0000-4000-8000-000000000003','a write over the revision kept is taken, with every kind of address');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000001','d5795000-0000-4000-8000-000000000004',array[]::text[])->>'revision','d5795000-0000-4000-8000-000000000003','one over an older revision is not');
select is(jsonb_array_length(public.open_tabs_kept('10000000-0000-0000-0000-000000000001')->'tabs'),8,'and changes nothing');

select is(public.open_tabs_kept('10000000-0000-0000-0000-000000000001')->'past','["d5795000-0000-4000-8000-000000000001"]'::jsonb,'the revision before it is remembered');
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array['plan/b/c5795000-0000-4000-8000-000000000003?new=agent'])$$,'23514',null,'an address no tab has is refused');

-- Addresses only.
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array['chat','Spring brief'])$$,'23514',null,'a title is refused');
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array['conversations/c5795000-0000-4000-8000-000000000002 Spring brief'])$$,'23514',null,'and one behind an address');
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array[E'chat\nSpring brief'])$$,'23514',null,'and one on a line of its own');
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array[null::text])$$,'23514',null,'and nothing at all');
select throws_ok($$select public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array_fill('chat'::text,array[51]))$$,'23514',null,'and more than 50');
select throws_ok($$select count(*) from public.open_tabs$$,'42501',null,'no Member reads the table itself');
select throws_ok($$insert into public.open_tabs(company_id,person_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004')$$,'42501',null,'nor writes it');

-- An Administrator, a Manager and a Member of another Company.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.open_tabs_kept('10000000-0000-0000-0000-000000000001'),'{"revision":null,"tabs":[],"past":[]}'::jsonb,'an Administrator reads none of another person''s tabs');
select throws_ok($$select tabs from public.open_tabs where person_id='20000000-0000-0000-0000-000000000004'$$,'42501',null,'nor in the table');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001','d5795000-0000-4000-8000-000000000003',gen_random_uuid(),array['chat'])->>'revision',null,'nor writes over them, their revision known');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.open_tabs_kept('10000000-0000-0000-0000-000000000001')->'tabs','[]'::jsonb,'nor does a Manager');
select set_config('request.jwt.claim.sub','b5795000-0000-0000-0000-000000000001',true);
select is(public.open_tabs_kept('10000000-0000-0000-0000-000000000001'),null,'a Member of another Company reads nothing here');
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001',null,gen_random_uuid(),array['chat']),null,'and keeps nothing here');
reset role;
set local role anon;
select throws_ok($$select public.open_tabs_kept('10000000-0000-0000-0000-000000000001')$$,'42501',null,'nobody signed out reads any');
reset role;
-- Granted the table by mistake one day, a person still reads no row: row-level security is on, with no policy.
grant select on public.open_tabs to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.open_tabs),0,'row-level security gives an Administrator no row');
reset role;
revoke select on public.open_tabs from authenticated;
select is((select count(*)::int from public.open_tabs where company_id='10000000-0000-0000-0000-000000000001'),1,'one row, the Viewer''s');
select ok((select bool_and(tab ~ '^[a-z]' and tab !~ '\s') from public.open_tabs t, unnest(t.tabs) tab),'whose every value is an address');

-- No more than the last 20 revisions, the newest last.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
do $$ declare was uuid := public.open_tabs_kept('10000000-0000-0000-0000-000000000001')->>'revision'; made uuid; begin
 for n in 1..25 loop
  made := 'e5795000-0000-4000-8000-'||lpad(n::text,12,'0'); perform public.keep_open_tabs('10000000-0000-0000-0000-000000000001',was,made,array['chat']); was := made;
 end loop;
end $$;
reset role;
select ok((select cardinality(past)=20 and past[20]::text like '%24' and past[1]::text like '%05' and revision::text like '%25' from public.open_tabs),'the last 20 revisions are remembered');

-- Gone with their place, and none of it back with them.
update public.members set role='contributor' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000004';
select is((select count(*)::int from public.open_tabs),1,'another Role keeps them');
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000004';
select is((select count(*)::int from public.open_tabs),0,'a Member removed leaves none');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.keep_open_tabs('10000000-0000-0000-0000-000000000001',null,gen_random_uuid(),array['chat']),null,'and keeps none any more');
reset role;
select * from finish();
rollback;
