begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
-- #3906: the sidebar view keeps Rows one or two, and an unknown rows choice is still refused. RS Learning: 1 Owner.

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"activity","group":"day","rows":"two","unread":false,"agents":[],"everyone":false,"people":[]}}',0)->>'kept',
 'true','a Member keeps Two lines');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')#>>'{view,conversations,rows}','two','and reads Two lines back');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"rows":"three"}}',1)$$,'23514',null,'an unknown rows choice is still refused');
reset role;
select * from finish();
rollback;
