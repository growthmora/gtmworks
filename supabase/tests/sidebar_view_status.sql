begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
-- #3905: the sidebar view keeps Group by status, and an unknown group is still refused. RS Learning: 1 Owner.

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"activity","group":"status","unread":false,"agents":[],"everyone":false,"people":[]}}',0)->>'kept',
 'true','a Member keeps Group by status');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,group}','status','and reads Group by status back');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"group":"colour"}}',1)$$,'23514',null,'an unknown group is still refused');
reset role;
select * from finish();
rollback;
