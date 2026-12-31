begin;
create extension if not exists pgtap with schema extensions;
select plan(53);
-- Update now (#443, #917): the install owner asks for an update and reads its state; an Owner of a second Company who is
-- not the install owner, a Manager, a Viewer and anyone signed out are refused and read nothing; the button the install
-- owner turned off refuses even them; and no role of the app reaches the row itself, so the switches and the state are
-- the updater's alone.
-- #917 (decision 0156): a second Company's Owner is not the install owner, though the install owner is.
insert into auth.users(id,email) values ('a9170000-0000-0000-0000-000000000001','second-owner@example.com');
insert into public.people(id,name) values ('a9170000-0000-0000-0000-000000000001','Second company owner');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','a9170000-0000-0000-0000-000000000001','owner');
-- #3098: each recorded request is an attempt of its own; this test counts them from none. #3168: the receipt answers the
-- state, attempt and generation of the one request it recorded, and every read carries the install's generation.
update public.install_updates set attempt=0;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->>'state','idle','the install owner reads the state');
select is(public.request_install_update_receipt()->>'state','requested','the install owner asks for an update');
select is(public.request_install_update_receipt()->>'attempt','1','the receipt answers the request''s own attempt');
select is(public.request_install_update_receipt()->>'attempt','1','asking again while it waits changes nothing, so it is the same attempt');
select is((public.install_update()->>'attempt')::int,1,'the request is attempt 1');
select ok(json_typeof(public.install_update()->'stage') = 'null','a request that waits for the host has no stage yet');
select throws_ok($$update public.install_updates set auto=true$$,'42501',null,'the install owner cannot turn automatic updates on');
select throws_ok($$select version from public.install_updates$$,'42501',null,'nor read the row itself');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'an Owner of another Company who is not the install owner reads nothing');
select throws_ok($$select public.request_install_update_receipt()$$,'42501','updateNotAllowed','and cannot ask');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select ok(public.install_update() is null,'a Manager reads nothing');
select throws_ok($$select public.request_install_update_receipt()$$,'42501','updateNotAllowed','a Manager cannot ask');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.request_install_update_receipt()$$,'42501','updateNotAllowed','a Viewer cannot ask');
reset role;
update public.install_updates set state='failed', changed_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.request_install_update_receipt()$$,'42501','updateFailedRecently','within an hour of a failed update a new request is refused');
reset role;
-- #468: a request that finds nothing newer is recorded as current, with the version still running, and the install owner reads it.
update public.install_updates set state='current', version='v1.2.3', changed_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->>'state','current','the install owner reads that the running version is the newest');
select is(public.install_update()->>'version','v1.2.3','with the version still running');
reset role;
-- #3098: the updater writes the stage it is in and its count; the install owner reads them with the attempt, and a failed
-- update's stage, how it ended and its reason. Only codes and counts the constraints allow reach the row.
update public.install_updates set state='updating', stage='start', stage_done=1, stage_total=2, stage_unit='engines', stage_at=now();
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->'stage'->>'name','start','the install owner reads the stage the update is in');
select is((public.install_update()->'stage'->>'done')||' of '||(public.install_update()->'stage'->>'total')||' '||(public.install_update()->'stage'->>'unit'),'1 of 2 engines','with what it counts done of its total');
reset role;
-- #3168: a restore writes the install's next generation onto the row it brought back, and the install owner reads it
-- beside the attempt, so a window that followed another history knows this one is newer.
update public.install_updates set generation=3;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((public.install_update()->>'generation')::int,3,'the install owner reads the generation of the history they follow');
reset role;
select throws_ok($$update public.install_updates set stage_done=3$$,'23514',null,'a count never passes its total');
select throws_ok($$update public.install_updates set stage_done=null$$,'23514',null,'a count names its total and its unit, or none of them');
select throws_ok($$update public.install_updates set stage='Pulling ghcr.io/x: 40%'$$,'23514',null,'a stage is one of its names, never a line of the host log');
select throws_ok($$update public.install_updates set reason='docker: permission denied'$$,'23514',null,'a reason is one of its codes, never a line of the host log');
update public.install_updates set state='failed', stage='backup', stage_done=null, stage_total=null, stage_unit=null, recovery='kept', reason='space', changed_at=now() - interval '2 hours';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.install_update()->>'recovery'||' '||(public.install_update()->>'reason')||' '||(public.install_update()->'stage'->>'name'),'kept space backup','the install owner reads where a failed update stopped, why, and that the previous version was kept');
select is(public.request_install_update_receipt()->>'state','requested','an hour after a failure the install owner asks again');
select is((public.install_update()->>'attempt')::int,2,'which is a new attempt');
select ok(json_typeof(public.install_update()->'stage') = 'null' and json_typeof(public.install_update()->'recovery') = 'null' and json_typeof(public.install_update()->'reason') = 'null','with nothing of the earlier attempt''s stage or outcome');
reset role;
update public.install_updates set button=false, state='idle';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.request_install_update_receipt()$$,'42501','updateButtonOff','with the button off the install owner cannot ask');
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
-- #4493: a nightly backup that failed is read by the install owner with when the last good one was taken, and by nobody
-- else; with no failure there is nothing to read.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(json_typeof(public.install_update()->'backup') = 'null','no failed nightly backup, nothing to read');
update public.install_updates set backup_failed_at='2026-12-23 03:20+00', backup_good_at='20261221T031900Z'::timestamptz;
set local role authenticated;
select is((public.install_update()->'backup'->>'failedAt')::timestamptz||' '||(public.install_update()->'backup'->>'lastGoodAt')::timestamptz,
 '2026-12-23 03:20+00'::timestamptz||' '||'2026-12-21 03:19+00'::timestamptz,'the install owner reads when the nightly backup failed and the last good one');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'an Owner of another Company who is not the install owner reads none of it');
reset role;
-- #4492: the Companies whose Agents wait for the version the pages run, by name and with why, for the install owner alone.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(json_typeof(public.install_update()->'agents') = 'null','no Company''s Agents wait, nothing to read');
insert into public.company_engines(id,address,key_encrypted) values
 ('44920000-0000-0000-0000-000000000001','http://gtmworks-engine-busy:8642','x'),('44920000-0000-0000-0000-000000000003','http://gtmworks-engine-old:8642','x');
update public.companies set engine_id=('44920000-0000-0000-0000-00000000000'||right(id::text,1))::uuid
 where id in ('10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003');
update public.install_updates set agents_waiting='[{"engine":"gtmworks-engine-old","why":"backup"},{"engine":"gtmworks-engine-busy","why":"working"},{"engine":"gtmworks-engine-nobody","why":"unread"}]';
set local role authenticated;
select is(public.install_update()->>'agents',
 (select json_agg(json_build_object('company',c.name,'why',case when c.id='10000000-0000-0000-0000-000000000001' then 'working' else 'backup' end) order by c.name)::text
  from public.companies c where c.id in ('10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003')),
 'the install owner reads each Company that waits by its name and why, and no Engine nobody is on');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'an Owner of a Company that waits, who is not the install owner, reads none of it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select ok(public.install_update() is null,'nor does a Manager');
reset role;
select throws_ok($$update public.install_updates set agents_waiting='{}'$$,'23514',null,'only a list is kept');
-- #4495: why the newest version's pages did not go in while people work, for the install owner alone.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(public.install_update()->>'pages' is null,'nothing holds the pages, nothing to read');
update public.install_updates set pages_waiting='cutover';
set local role authenticated;
select is(public.install_update()->>'pages','cutover','the install owner reads why');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'another Company''s Owner reads none of it');
reset role;
select throws_ok($$update public.install_updates set pages_waiting='Two words'$$,'23514',null,'only a code is kept');
-- #5766: a disk that is short and an updater that has stopped, for the install owner alone.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(json_typeof(public.install_update()->'disk')='null' and public.install_update()->>'updaterStopped' is null,'an updater that never ran says nothing');
update public.install_updates set updater_ran_at=now()-interval '23 hours', disk_free_mb=1400, disk_low_at='2026-12-30 03:20+00';
set local role authenticated;
select is(public.install_update()->'disk'->>'freeMb'||' '||(public.install_update()->'disk'->>'since')::timestamptz,'1400 '||'2026-12-30 03:20+00'::timestamptz,'the install owner reads what is left of the disk and since when');
select ok(public.install_update()->>'updaterStopped' is null,'an updater that ran within the day has not stopped');
select set_config('request.jwt.claim.sub','a9170000-0000-0000-0000-000000000001',true);
select ok(public.install_update() is null,'another Company''s Owner reads none of it');
reset role;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
update public.install_updates set updater_ran_at='2026-01-02 09:00+00';
select is((public.install_update()->>'updaterStopped')::timestamptz,'2026-01-02 09:00+00'::timestamptz,'one that has not run for a day has stopped, with when it last ran');
select ok(json_typeof(public.install_update()->'disk')='null','and what it last read of the disk is too old to tell');
select * from finish();
rollback;
