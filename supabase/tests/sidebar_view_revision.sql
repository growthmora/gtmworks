begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
-- #3489: a view is kept over the revision it was built on; a write over an older one changes nothing and answers the
-- view kept now, and Reset view keeps the revision rising. #3490: the database keeps only the sidebar's own choices, a
-- Member calling set_sidebar_view straight through PostgREST too. RS Learning: 1 Owner, 4 Viewer.

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),'{"view":{},"revision":0}'::jsonb,'none kept: the default, at revision 0');
-- Two browsers read the view at revision 0; the laptop keeps a change first.
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"name"}}',0),'{"kept":true,"revision":1}'::jsonb,'the laptop keeps its change over revision 0');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"group":"agent"}}',0),
 '{"kept":false,"view":{"conversations":{"sort":"name"}},"revision":1}'::jsonb,'the phone''s change over the older revision is answered the laptop''s view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),'{"view":{"conversations":{"sort":"name"}},"revision":1}'::jsonb,'and changes nothing');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"name","group":"agent"}}',1),'{"kept":true,"revision":2}'::jsonb,'made again on that view, it is kept');
-- Reset view empties the view and raises the revision: a tab that read before it cannot bring the old view back.
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',null,2),'{"kept":true,"revision":3}'::jsonb,'Reset view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),'{"view":{},"revision":3}'::jsonb,'keeps the default, at a new revision');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"created"}}',2)->>'kept','false','a tab from before the reset is refused');
-- The previous release's functions: its read says none kept after Reset view, and its writes raise the revision too.
select is(public.sidebar_view('10000000-0000-0000-0000-000000000001'),null,'the previous release reads the reset view as none kept');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"sections":{"folded":["agents"]}}'),true,'the previous release keeps a view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001')->'revision','4'::jsonb,'and raises the revision');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',null),true,'the previous release''s Reset view');
select is(public.sidebar_view_kept('10000000-0000-0000-0000-000000000001'),'{"view":{},"revision":5}'::jsonb,'keeps the row and raises the revision');

-- #3490: a Viewer calling the function straight keeps only choices the sidebar knows.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"extra":"<script>"}',0)$$,'23514',null,'an unknown key is refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"sort":"size"}}',0)$$,'23514',null,'an unknown choice is refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"sections":{"hidden":["bogus"]}}',0)$$,'23514',null,'an unknown section is refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001',jsonb_build_object('projects',jsonb_build_object('order',(select jsonb_agg('p'||n) from generate_series(1,201) n))),0)$$,
 '23514',null,'a list of 201 items is refused');
select throws_ok($$select public.set_sidebar_view('10000000-0000-0000-0000-000000000001','{"conversations":{"agents":[1]}}')$$,'23514',null,'the previous release''s write is checked too');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000001',
 '{"conversations":{"sort":"activity","group":"day","unread":false,"agents":["lead"]},"projects":{"sort":"manual","agents":[],"order":["ads p1"]},"sections":{"order":["agents","projects","conversations","addons","more"],"hidden":["more"],"folded":["agents"]}}',0)->>'kept',
 'true','a view the route would keep is kept');
select is(public.set_sidebar_view('10000000-0000-0000-0000-000000000002','{}',0),null,'not a Member of that Company: nothing kept');
reset role;
select is(public.sidebar_view_fits(jsonb_build_object('projects',jsonb_build_object('order',(select jsonb_agg('p'||n) from generate_series(1,200) n)))),true,'200 items fit');
select * from finish();
rollback;
