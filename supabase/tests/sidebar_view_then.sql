begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #3910: the sidebar view keeps Then by and the folded inner groups; a non-Administrator reads Then by Person and a
-- Then by matching their Group dropped; an unknown Then by or a folded inner group key that is not a string is refused.
-- RS Learning: 1 Owner (Omar), 1 Manager (Sara).

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"activity","group":"agent","then":"label","folded":["agent:lead>today"]}}',0)->>'kept',
 'true','a Member keeps Then by and a folded inner group');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,then}','label','and reads Then by back');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,folded,0}','agent:lead>today','and the folded inner group');

-- The Manager keeps the person choice in their own row (the route refuses this save; the stored row is read for who
-- they are now), and their read drops it.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"activity","group":"person","then":"person","folded":["person:20000000-0000-0000-0000-000000000001>day"]}}',0)->>'kept',
 'true','the stored row holds Group by Person and Then by Person');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,then}','none','a non-Administrator reads Then by Person dropped');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"group":"person","then":"status"}}',1)->>'kept','true','the stored row holds Then by status beside Group by Person');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,then}','none','a non-Administrator reads Then by matching the demoted Group dropped');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"then":"colour"}}',2)$$,'23514',null,'an unknown Then by choice is refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"folded":[1]}}',2)$$,'23514',null,'a folded inner group that is not a string is refused');
reset role;
select * from finish();
rollback;
