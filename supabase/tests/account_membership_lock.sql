begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(6);
-- #3127: a person's Delete account and an operator's `company add` naming them (create_company_with_owner) take the same
-- per-person lock, so the second to run reads what the first committed. Each order is run for real in two other sessions
-- (dblink), since one transaction cannot race itself: what they write is committed, so it is made on people of its own
-- and taken away again at the end (and at the start, should an earlier run have stopped half way).
-- Person …01 deletes their account first, then the Company add names them; person …02 is named by a Company add first
-- (which also makes Manager, …0002, an Administrator of the new Company, so it is not their last), then deletes their
-- account.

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
-- The session's error, or OK: the answer is read and its connection left ready for the next command.
create function pg_temp.outcome(name text) returns text language plpgsql as $$
declare message text;
begin
 perform * from extensions.dblink_get_result(name,false) t(r text);
 message:=extensions.dblink_error_message(name);
 perform * from extensions.dblink_get_result(name,false) t(r text);
 return message;
end $$;
create function pg_temp.clean() returns void language plpgsql as $$
begin
 perform extensions.dblink_exec('setup',$q$
  set session_replication_role=replica;
  create temp table lock_companies on commit drop as select id from public.companies
   where engine_id in ('a3127000-0000-4000-8000-000000000011','a3127000-0000-4000-8000-000000000012');
  delete from public.members where person_id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002')
   or company_id in (select id from lock_companies);
  delete from public.member_audit where person_id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002')
   or company_id in (select id from lock_companies);
  delete from public.company_log where company_id in (select id from lock_companies);
  set session_replication_role=origin;
  delete from public.companies where engine_id in ('a3127000-0000-4000-8000-000000000011','a3127000-0000-4000-8000-000000000012');
  delete from public.company_engines where id in ('a3127000-0000-4000-8000-000000000011','a3127000-0000-4000-8000-000000000012');
  delete from public.addon_person_erasures where person_id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002');
  delete from public.people where id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002');
  delete from auth.users where id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002');
 $q$);
end $$;

select pg_temp.connect('setup');
select pg_temp.clean();
select extensions.dblink_exec('setup',$q$
 insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','a3127000-0000-4000-8000-000000000001','authenticated','authenticated','lock-first@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','',''),
 ('00000000-0000-0000-0000-000000000000','a3127000-0000-4000-8000-000000000002','authenticated','authenticated','lock-second@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
 insert into public.people(id,name,language) values ('a3127000-0000-4000-8000-000000000001','Lock first','en'),('a3127000-0000-4000-8000-000000000002','Lock second','en')
  on conflict (id) do nothing;
 insert into public.company_engines(id,address,key_encrypted) values
  ('a3127000-0000-4000-8000-000000000011','http://lock-first.invalid','x'),('a3127000-0000-4000-8000-000000000012','http://lock-second.invalid','x');
$q$);
select pg_temp.connect('deletion');
select pg_temp.connect('company');

-- Delete account first: it holds its transaction open while the Company add naming the person is sent.
select extensions.dblink_exec('deletion','begin');
select extensions.dblink_exec('deletion',$q$set local "request.jwt.claim.sub" to 'a3127000-0000-4000-8000-000000000001'$q$);
select extensions.dblink_exec('deletion','set local role authenticated');
select * from extensions.dblink('deletion','select public.delete_my_account()::text') t(r text);
select extensions.dblink_exec('company','begin');
select extensions.dblink_send_query('company',$q$/*company*/ select public.create_company_with_owner('a3127000-0000-4000-8000-000000000011','Lock first','a3127000-0000-4000-8000-000000000001',null,null,'lock-3127-first')$q$);
select is(pg_temp.wait_state('company'),'waiting','a Company add naming a person whose Delete account is under way waits for it');
select extensions.dblink_exec('deletion','commit');
select matches(pg_temp.outcome('company'),'accountClosed','and is then refused for the closed account');
select extensions.dblink_exec('company','commit');

-- The Company add first: it holds its transaction open while the person's Delete account is sent.
select extensions.dblink_exec('company','begin');
select * from extensions.dblink('company',$q$select public.create_company_with_owner('a3127000-0000-4000-8000-000000000012','Lock second','a3127000-0000-4000-8000-000000000002',null,null,'lock-3127-second')$q$) t(r text);
select extensions.dblink_exec('company',$q$insert into public.members(company_id,person_id,role)
 select id,'20000000-0000-0000-0000-000000000002','owner' from public.companies where slug='lock-3127-second'$q$);
select extensions.dblink_exec('deletion','begin');
select extensions.dblink_exec('deletion',$q$set local "request.jwt.claim.sub" to 'a3127000-0000-4000-8000-000000000002'$q$);
select extensions.dblink_exec('deletion','set local role authenticated');
select extensions.dblink_send_query('deletion',$q$/*deletion*/ select public.delete_my_account()$q$);
select is(pg_temp.wait_state('deletion'),'waiting','a Delete account while a Company add naming the person is under way waits for it');
select extensions.dblink_exec('company','commit');
select is(pg_temp.outcome('deletion'),'OK','and then goes through');
select extensions.dblink_exec('deletion','commit');

select is((select count(*)::int from public.members m join auth.users u on u.id=m.person_id
 where m.person_id in ('a3127000-0000-4000-8000-000000000001','a3127000-0000-4000-8000-000000000002')
  and m.removed_at is null and u.banned_until>now()),0,'in either order no closed account holds an active membership');
select ok((select m.removed_at is not null and u.banned_until>now() from public.members m join auth.users u on u.id=m.person_id
 join public.companies c on c.id=m.company_id where m.person_id='a3127000-0000-4000-8000-000000000002' and c.slug='lock-3127-second'),
 'the deletion removed the Owner membership the Company add gave');

select pg_temp.clean();
select extensions.dblink_disconnect('deletion');
select extensions.dblink_disconnect('company');
select extensions.dblink_disconnect('setup');
select * from finish();
rollback;
