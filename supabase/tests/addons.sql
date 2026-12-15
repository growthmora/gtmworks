begin;
create extension if not exists pgtap with schema extensions;
select plan(33);
-- #1367: an Administrator installs, removes and updates an Add-on of the catalogue for their Company. The first install
-- waits for the updater; on an install that runs it, another Company's install only turns it on. Removing keeps the data;
-- deleting it is its own act, confirmed by the Company's name, and both are in the Activity log. Nobody else asks, and no
-- role of the app reaches the rows.
delete from public.company_addons; delete from public.install_addons;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.company_addons('10000000-0000-0000-0000-000000000001')->0->>'state','idle','an Administrator reads the catalogue, nothing installed');
select is(public.install_addon('10000000-0000-0000-0000-000000000001','plan-board'),'requested','the first install records a request for the updater');
select is(public.install_addon('10000000-0000-0000-0000-000000000001','plan-board'),'requested','asking again while it waits changes nothing');
select is(public.addons_on('10000000-0000-0000-0000-000000000001'),'{}'::text[],'it is not on until the updater installed it');
select throws_ok($$select public.install_addon('10000000-0000-0000-0000-000000000001','elsewhere')$$,'22023','addonUnknown','nothing outside the catalogue');
select throws_ok($$select * from public.install_addons$$,'42501',null,'an Administrator cannot read the install''s row');
select throws_ok($$update public.company_addons set turned_on=true$$,'42501',null,'nor turn it on by hand');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.install_addon('10000000-0000-0000-0000-000000000001','plan-board')$$,'42501','addonNotAllowed','a Manager cannot install');
select ok(public.company_addons('10000000-0000-0000-0000-000000000001') is null,'and reads nothing of the Add-ons page');
select throws_ok($$select public.remove_addon('10000000-0000-0000-0000-000000000001','plan-board')$$,'42501','addonNotAllowed','nor remove');
reset role;
-- The updater, as postgres, writes how the install ended: the version the install printed, a main build's with its build
-- after it (#3410), and nothing else.
select lives_ok($$update public.install_addons set version='0.2.0 (main a1b2c3d)'$$,'a main build''s Add-on is recorded with its build');
select throws_ok($$update public.install_addons set version='0.2.0 (main a1b2c3d); drop'$$,'23514',null,'a version line with anything else is refused');
select throws_ok($$update public.install_addons set version='main'$$,'23514',null,'and a build with no version');
update public.install_addons set state='done', version='0.2.0', changed_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.addons_on('10000000-0000-0000-0000-000000000001'),'{plan-board}'::text[],'once installed it is on for every Member, a Viewer too');
select is(public.addons_on('10000000-0000-0000-0000-000000000003'),'{}'::text[],'and on for no other Company');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_addon('10000000-0000-0000-0000-000000000003','plan-board'),'on','another Company''s install turns it on at once, with no pull');
select is((select count(*)::int from public.company_log where source='company_addons' and action='addon_installed'),2,'each install is in its Company''s Activity log');
select is(public.update_addon('10000000-0000-0000-0000-000000000001','plan-board'),'requested','an update is a request for the updater');
select ok(public.remove_addon('10000000-0000-0000-0000-000000000003','plan-board'),'removing turns it off for the Company');
select is(public.addons_on('10000000-0000-0000-0000-000000000003'),'{}'::text[],'it is off there');
select is(public.addons_on('10000000-0000-0000-0000-000000000001'),'{plan-board}'::text[],'and still on for the other Company');
select throws_ok($$select public.delete_addon_data('10000000-0000-0000-0000-000000000001','plan-board','RS Learning')$$,'55000','addonStillOn','a Company''s data is not deleted while it is on');
select throws_ok($$select public.delete_addon_data('10000000-0000-0000-0000-000000000003','plan-board','aleem')$$,'22023','addonDataNotConfirmed','without the Company''s name typed again nothing is deleted');
select ok(public.delete_addon_data('10000000-0000-0000-0000-000000000003','plan-board','Aleem'),'with it typed the Company''s data is asked of the Add-on');
select is((select details->>'private' from public.company_log where source='company_addons' and action='addon_data_deleted'),'owners','and the deletion is in the Activity log');
select ok((public.company_addons('10000000-0000-0000-0000-000000000003')->0->>'erasing')::boolean,'the page says it is being deleted until the Add-on has');
select ok(public.delete_addon_data('10000000-0000-0000-0000-000000000003','plan-board','Aleem'),'confirming again while it waits');
select is((select count(*)::int from public.company_log where source='company_addons' and action='addon_data_deleted'),2,'and is in the Activity log too');
select throws_ok($$select * from public.addon_erasures$$,'42501',null,'an Administrator cannot read the erasures');
reset role;
select is((select count(*)::int from public.addon_erasures where erased_at is null),1,'widens the one waiting request');
-- The Add-on's role reads its own erasures and marks them erased, and nothing more. The test takes the role for a moment
-- (rolled back with everything else).
grant plan_board to current_user;
-- pgTAP is out of the role's reach, so what it saw is kept in settings and checked after.
set local role plan_board;
select set_config('test.seen',(select count(*)::text from public.addon_erasures where erased_at is null),true);
update public.addon_erasures set erased_at=now(), boards=2 where erased_at is null;
do $$ begin
 update public.addon_erasures set company_id='10000000-0000-0000-0000-000000000001';
 perform set_config('test.moved','yes',true);
exception when insufficient_privilege then perform set_config('test.moved','refused',true);
end $$;
reset role;
select is(current_setting('test.seen'),'1','the Plan board reads the erasure asked of it');
select is(current_setting('test.moved'),'refused','and may not move it to another Company');
set local role authenticated;
select ok(not (public.company_addons('10000000-0000-0000-0000-000000000003')->0->>'erasing')::boolean,'once it has, the page says so');
select * from finish();
rollback;
