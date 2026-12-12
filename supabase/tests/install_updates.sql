begin;
create extension if not exists pgtap with schema extensions;
select plan(21);
-- Update now (#443, #917): the install owner asks for an update and reads its state; an Owner of a second Company who is
-- not the install owner, a Manager, a Viewer and anyone signed out are refused and read nothing; the button the install
-- owner turned off refuses even them; and no role of the app reaches the row itself, so the switches and the state are
-- the updater's alone.
-- #917 (decision 0156): a second Company's Owner is not the install owner, though the install owner is.
insert into auth.users(id,email) values ('a9170000-0000-0000-0000-000000000001','second-owner@example.com');
insert into public.people(id,name) values ('a9170000-0000-0000-0000-000000000001','Second company owner');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','a9170000-0000-0000-0000-000000000001','owner');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->>'state','idle','the install owner reads the state');
select is(public.request_install_update(),'requested','the install owner asks for an update');
select is(public.request_install_update(),'requested','asking again while it waits changes nothing');
select throws_ok($$update public.install_updates set auto=true$$,'42501',null,'the install owner cannot turn automatic updates on');
select throws_ok($$select version from public.install_updates$$,'42501',null,'nor read the row itself');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'an Owner of another Company who is not the install owner reads nothing');
select throws_ok($$select public.request_install_update()$$,'42501','updateNotAllowed','and cannot ask');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select ok(public.install_update() is null,'a Manager reads nothing');
select throws_ok($$select public.request_install_update()$$,'42501','updateNotAllowed','a Manager cannot ask');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.request_install_update()$$,'42501','updateNotAllowed','a Viewer cannot ask');
reset role;
update public.install_updates set state='failed', changed_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.request_install_update()$$,'42501','updateFailedRecently','within an hour of a failed update a new request is refused');
reset role;
-- #468: a request that finds nothing newer is recorded as current, with the version still running, and the install owner reads it.
update public.install_updates set state='current', version='v1.2.3', changed_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->>'state','current','the install owner reads that the running version is the newest');
select is(public.install_update()->>'version','v1.2.3','with the version still running');
reset role;
update public.install_updates set button=false, state='idle';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.request_install_update()$$,'42501','updateButtonOff','with the button off the install owner cannot ask');
select is((public.install_update()->>'button')::boolean,false,'and reads that the button is off');
reset role;
set local role service_role;
select throws_ok($$update public.install_updates set button=true$$,'42501',null,'the service role cannot turn the button on');
-- #2889: a signed-in member marks the install used, at most once a minute; a signed-out caller cannot, and none reads it.
reset role;
update public.install_updates set used_at=null;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select lives_ok($$select public.note_install_use()$$,'a Viewer marks the install used');
select throws_ok($$select used_at from public.install_updates$$,'42501',null,'and cannot read when it was');
reset role;
select ok((select used_at > now() - interval '1 minute' from public.install_updates),'the time of the last use is recorded');
update public.install_updates set used_at=now() - interval '30 seconds';
set local role authenticated;
select public.note_install_use();
reset role;
select ok((select used_at < now() - interval '20 seconds' from public.install_updates),'within a minute of the last mark the row is not written again');
set local role anon;
select throws_ok($$select public.note_install_use()$$,'42501',null,'a signed-out caller cannot mark the install used');
reset role;
select * from finish();
rollback;
