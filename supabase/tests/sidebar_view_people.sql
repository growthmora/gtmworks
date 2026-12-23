begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #3904: the sidebar view keeps an Administrator's People filter and Group by Person, and a non-Administrator reads the
-- stored person choice dropped. RS Learning: 1 Owner, 1 Manager.

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"name","group":"person","everyone":true,"people":["20000000-0000-0000-0000-000000000003"],"agents":[]}}',0)->>'kept',
 'true','an Administrator keeps People and Group by Person');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,group}','person','and reads Group by Person back');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,everyone}','true','and Everyone');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,people,0}','20000000-0000-0000-0000-000000000003','and the chosen people');

-- The Manager keeps the same shape in their own row (the route refuses this save; the stored row is read for who they
-- are now), and their read drops the person choice while keeping the rest.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"name","group":"person","everyone":true,"people":["20000000-0000-0000-0000-000000000003"],"agents":[]}}',0)->>'kept',
 'true','the stored row holds the person choice');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,group}','status','a non-Administrator reads Group by Person dropped');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,everyone}',null::text,'and Everyone dropped');
select is((public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>'{view,conversations}') ? 'people',false,'and chosen people dropped');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,sort}','name','while the rest stays');

select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"group":"colour"}}',1)$$,'23514',null,'an unknown group is still refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"everyone":"yes"}}',1)$$,'23514',null,'everyone must be boolean');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"people":[1]}}',1)$$,'23514',null,'a people list holds strings only');
reset role;
select is(public.sidebar_view_fits('{"conversations":{"group":"person","everyone":true,"people":["p"]}}'::jsonb),true,'the new choices fit');
select * from finish();
rollback;
