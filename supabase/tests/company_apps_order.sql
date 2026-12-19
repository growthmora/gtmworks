begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(19);
-- #3180: every Activity line about one Company, Agent and App is written under the same lock, and stamped with the time
-- it is written: a turn-off that waited for a repair's lock can no longer be stamped after a later re-Add's On, which
-- would leave Activity on Off while Hermes has the App on. Each order is run for real in other sessions (dblink), since
-- one transaction cannot race itself: what they write is committed, so it is made on seeded Company 1 and an Agent of its
-- own, and taken away again at the end (and at the start, should an earlier run have stopped half way). The Write the
-- line step's correction is then checked on that Agent's lines: an Off is written only after the repaired On it belongs
-- to, never over a later Add's On, and is marked as written later.

-- The other sessions sign in as this test's own role, by password over the network address it reached the server on: the
-- server lets only a superuser use a trusted (loopback) connection from dblink.
create function pg_temp.connect(name text) returns void language sql as $$
 select extensions.dblink_connect(name,format('host=%s port=%s dbname=%s user=%s password=postgres',
  coalesce(host(inet_server_addr()),'127.0.0.1'),current_setting('port'),current_database(),current_user))::text $$;
-- Waits until the session's query is held on a lock or has finished: its answer then says which.
create function pg_temp.wait_state(name text) returns text language plpgsql as $$
begin
 for i in 1..200 loop
  if extensions.dblink_is_busy(name)=0 then return 'finished'; end if;
  -- pg_stat_activity is read once per transaction unless its snapshot is let go.
  perform pg_stat_clear_snapshot();
  if exists(select 1 from pg_stat_activity a where a.query like '%/*'||name||'*/%' and a.pid<>pg_backend_pid() and a.wait_event_type='Lock') then return 'waiting'; end if;
  perform pg_sleep(0.05);
 end loop;
 return 'timed out';
end $$;
-- Waits until the session's query has finished, for a check made after the lock it waited on is let go: the session may
-- not have woken from that wait yet, so the first state seen (still waiting) is not the answer (#3733).
create function pg_temp.wait_finished(name text) returns text language plpgsql as $$
begin
 for i in 1..200 loop
  if extensions.dblink_is_busy(name)=0 then return 'finished'; end if;
  perform pg_sleep(0.05);
 end loop;
 return 'timed out';
end $$;
-- The session's error, or OK: the answer is read and its connection left ready for the next command.
create function pg_temp.outcome(name text) returns text language plpgsql as $$
declare message text;
begin
 perform * from extensions.dblink_get_result(name,false) t(r text);
 message:=extensions.dblink_error_message(name);
 perform * from extensions.dblink_get_result(name,false) t(r text);
 return message;
end $$;
-- The Agent of its own this test writes for, and every line and row about it, away again.
create function pg_temp.clean() returns void language plpgsql as $$
begin
 perform extensions.dblink_exec('setup',$q$
  set session_replication_role=replica;
  delete from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'app'='line-order-3180';
  delete from public.company_audit where company_id='10000000-0000-0000-0000-000000000001' and app='line-order-3180';
  delete from public.agent_looks where agent_id='a3180000-0000-4000-8000-000000000001';
  delete from public.agent_profiles where agent_id='a3180000-0000-4000-8000-000000000001';
  delete from public.hermes_agents where id='a3180000-0000-4000-8000-000000000001';
  delete from public.company_profiles where company_id='10000000-0000-0000-0000-000000000001' and profile='co-10000000000000000000000000000001';
  set session_replication_role=origin;
 $q$);
end $$;

select pg_temp.connect('setup');
select pg_temp.clean();
select extensions.dblink_exec('setup',$q$
 set session_replication_role=replica;
 insert into public.company_profiles(company_id,profile,tools_confirmed) values ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001',true);
 insert into public.hermes_agents(id,company_id,name,is_default,profile) values
  ('a3180000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','Line order',false,'ag-a3180000000040008000000000000001');
 set session_replication_role=origin;
$q$);
select pg_temp.connect('repair');
select pg_temp.connect('off');
select pg_temp.connect('add');

-- A repair writes its On line for the Agent and holds the lock until its transaction ends.
select extensions.dblink_exec('repair','begin');
select extensions.dblink_exec('repair',$q$set local "request.jwt.claim.sub" to '20000000-0000-0000-0000-000000000001'$q$);
select extensions.dblink_exec('repair','set local role authenticated');
select is(r,'true','the repair writes its line and holds the lock')
 from extensions.dblink('repair',$q$select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001','{}')::text$q$) t(r text);
-- A turn-off for that Agent changes Hermes and then waits on the repair's lock to write its line.
select extensions.dblink_exec('off','begin');
select extensions.dblink_exec('off',$q$set local "request.jwt.claim.sub" to '20000000-0000-0000-0000-000000000001'$q$);
select extensions.dblink_exec('off','set local role authenticated');
select extensions.dblink_send_query('off',$q$/*off*/ select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')$q$);
select is(pg_temp.wait_state('off'),'waiting','a turn-off waits for the repair''s lock');
-- A later re-Add turns the App on and writes its On: it takes the same lock, so it waits behind that turn-off and sorts
-- after it. Without the lock its line landed first, and the turn-off that took the lock later was stamped after it.
select extensions.dblink_exec('add','begin');
select extensions.dblink_exec('add',$q$set local "request.jwt.claim.sub" to '20000000-0000-0000-0000-000000000001'$q$);
select extensions.dblink_exec('add','set local role authenticated');
select extensions.dblink_send_query('add',$q$/*add*/ select public.record_app_connected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'off')$q$);
select is(pg_temp.wait_state('add'),'waiting','a re-Add''s On waits for the turn-off it must sort after');

select extensions.dblink_exec('repair','commit');
select is(pg_temp.wait_finished('off'),'finished','the turn-off goes through once the repair commits');
select pg_temp.outcome('off');
select extensions.dblink_exec('off','commit');
select is(pg_temp.wait_finished('add'),'finished','and the re-Add''s On after it');
select pg_temp.outcome('add');
select extensions.dblink_exec('add','commit');

select is((select jsonb_agg(g.action order by g.created_at,g.id) from public.company_log g
  where g.company_id='10000000-0000-0000-0000-000000000001' and g.details->>'app'='line-order-3180'),
 jsonb_build_array('app_connected','app_disconnected','app_connected'),
 'the lines are the order Hermes saw: the repair''s On, the turn-off, then the re-Add''s On, so the log ends on On');

-- The Write the line step's correction (#3180): the Off an interrupted turn-off left out is written only after the
-- repaired On it belongs to, never over a later Add's own On, and is marked as written later, a correction of the state
-- rather than a turn-off the person who pressed performed.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select is((select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')),false,
 'the re-Add''s own On is a later Add: no Off is written over it');
select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001','{}',now()+interval '1 minute')),true,
 'the App turned off again, its missing On is written');
select is((select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')),true,
 'and the Off the App had without a line is written after it');
select is((select jsonb_build_array(g.action,g.details->>'recorded_later') from public.company_log g
  where g.company_id='10000000-0000-0000-0000-000000000001' and g.details->>'app'='line-order-3180'
  order by g.created_at desc,g.id desc limit 1),
 jsonb_build_array('app_disconnected','true'),'marked as written later, never as a turn-off by whoever pressed');
select is((select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')),false,
 'a second press writes none');
-- A turn-off that wrote its own line between the step's read and its correction is not written again: the correction
-- sees that Off as the newest line, writes none, and the log keeps the one Off the turn-off logged.
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001','{}',now()+interval '1 minute')),true,
 'the App came back on, its missing On is written for the next press');
select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off');
select is((select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')),false,
 'a turn-off that logged its own line is not written a second time');
select is((select jsonb_build_array(g.action,g.details->>'recorded_later') from public.company_log g
  where g.company_id='10000000-0000-0000-0000-000000000001' and g.details->>'app'='line-order-3180'
  order by g.created_at desc,g.id desc limit 1),
 jsonb_build_array('app_disconnected',null::text),'the log ends on that one Off, the turn-off''s own line');
-- The other order of the same race: the correction is written first, and the turn-off's own line arrives after it. That
-- line writes none while the correction is the newest line, so one turn-off still leaves one Off.
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001','{}',now()+interval '1 minute')),true,
 'the App is on again, its missing On written');
select is((select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')),true,
 'the step corrects the log first');
select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off',now());
select is((select jsonb_build_array(g.action,g.details->>'recorded_later') from public.company_log g
  where g.company_id='10000000-0000-0000-0000-000000000001' and g.details->>'app'='line-order-3180'
  order by g.created_at desc,g.id desc limit 1),
 jsonb_build_array('app_disconnected','true'),'the turn-off''s own line writes none over it, one Off not two');
-- A different act is not the turn-off the correction stands for: a Remove of an App the profile already had off writes
-- its own line, even within the five seconds the two clocks may differ by.
select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'off','absent',now());
select is((select jsonb_build_array(g.action,g.details->>'recorded_later',g.details->>'now') from public.company_log g
  where g.company_id='10000000-0000-0000-0000-000000000001' and g.details->>'app'='line-order-3180'
  order by g.created_at desc,g.id desc limit 1),
 jsonb_build_array('app_disconnected',null::text,'absent'),'a Remove from off keeps its own line within the allowance');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.record_app_disconnected_missing('10000000-0000-0000-0000-000000000001','line-order-3180','a3180000-0000-4000-8000-000000000001',array[]::text[],'on','off')$$,
 '42501','appsNotAllowed','a Manager cannot correct the log');
reset role;

select pg_temp.clean();
select extensions.dblink_disconnect('repair');
select extensions.dblink_disconnect('off');
select extensions.dblink_disconnect('add');
select extensions.dblink_disconnect('setup');
select * from finish();
rollback;
