begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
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
-- The updater, as postgres, writes how the install ended.
update public.install_addons set state='done', version='0.1.0', changed_at=now();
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
select is(public.delete_addon_data('10000000-0000-0000-0000-000000000003','plan-board','Aleem'),0,'with it typed the Company''s data is deleted');
select is((select details->>'private' from public.company_log where source='company_addons' and action='addon_data_deleted'),'owners','and the deletion is in the Activity log');
select * from finish();
rollback;
