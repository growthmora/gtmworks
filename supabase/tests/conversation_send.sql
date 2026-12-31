begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
-- #876: a send is checked before any Run starts. The person is an active Member and not a Viewer, the Conversation is
-- theirs, and they may talk to its Agent; a new Conversation's row is written first, on the session id gtmworks chose.
-- PQ Learning's Owner (…01), Manager (…02), Contributor (…03) and Viewer (…04).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values('a8760000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'f8760000-0000-0000-0000-000000000001', 'Lead', true, 'co-10000000000000000000000000000001'),
 ('a8760000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f8760000-0000-0000-0000-000000000002','Faye',false,'default');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c8760000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Lead','gtmworks-c8760000-0000-0000-0000-000000000009');
insert into public.member_notes(company_id,person_id,note) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Write to me in short lines.'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Omar likes tables.');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
create temporary table first_open as select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Plan the launch') as answer;
select is((select answer-'session' from first_open),
 jsonb_build_object('state','engine','agent','a8760000-0000-0000-0000-000000000001','note','Write to me in short lines.','owner',false,'made',true),
 'a new Conversation is the sender''s, with their own note and no one else''s, and its row written by this send');
select matches((select answer->>'session' from first_open),'^gtmworks-[0-9a-f-]{36}$','on a session id the database chose');
select is((select hermes_session_id from public.conversations where id='c8760000-0000-0000-0000-000000000001'),(select answer->>'session' from first_open),'its row is written before any Run starts');
-- #1095: a Conversation that held a model of its own before the update sends no model, so the Engine runs its Agent's.
reset role;
update public.conversations set model='{"provider":"openrouter","model":"anthropic/claude-sonnet"}' where id='c8760000-0000-0000-0000-000000000001';
set local role authenticated;
select ok(not (public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Plan the launch') ? 'model'),
 'a Conversation that held a model of its own answers none: its Run runs on its Agent''s model');
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000002','Again')->>'session',(select answer->>'session' from first_open),'a second send keeps its session and its Agent');
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000002','a8760000-0000-0000-0000-000000000002','Hi')$$,'P0002',null,'a Member who may not talk to that Agent is refused');
select is((select count(*)::int from public.conversations where id='c8760000-0000-0000-0000-000000000002'),0,'and no row is written for it');
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000009','a8760000-0000-0000-0000-000000000001','Hi')$$,'P0002',null,'another Member''s Conversation is refused');
select ok(not exists(select 1 from pg_proc where proname in ('start_engine_conversation','open_engine_conversation') and pronargs<>4),'no caller names a session: the database chooses it');

-- #883: the old Conversation record is switched off. A Conversation the old record held before any Run of it closed has
-- no session: its next send gives it one; a message addressed to a Member has no place on the Engine, new or not.
reset role;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('c8760000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a8760000-0000-0000-0000-000000000001','Lead');
set local role authenticated;
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000006','a8760000-0000-0000-0000-000000000001','Hi')->>'state','engine','a Conversation the old record held goes on the Engine');
select matches((select hermes_session_id from public.conversations where id='c8760000-0000-0000-0000-000000000006'),'^gtmworks-[0-9a-f-]{36}$','and its row is given a session on its first send');
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000005','a8760000-0000-0000-0000-000000000001','@Omar have a look')$$,'22023','conversationAddressedOnEngine','a new Conversation''s message addressed to a Member is refused');
select is((select count(*)::int from public.conversations where id='c8760000-0000-0000-0000-000000000005'),0,'and no row is written for it');
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','@Omar have a look')$$,'22023','conversationAddressedOnEngine','so is one in a Conversation already on the Engine');
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000005','a8760000-0000-0000-0000-000000000001','Hi')->>'state','engine','a new Conversation goes on the Engine in every Company');
select is(public.open_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Hi')-'session',
 public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Hi')-'session','the previous release''s name answers as this one''s');
-- #1098: the archive mark is the Engine session's own. A row the previous release marked archived takes a message, and
-- the send neither writes that old mark nor logs a restore: the app clears the session's mark in the Engine, and the
-- person wrote, they did not restore.
reset role;
update public.conversations set archived_at=now(),archived_by='20000000-0000-0000-0000-000000000002' where id='c8760000-0000-0000-0000-000000000001';
set local role authenticated;
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000001','a8760000-0000-0000-0000-000000000001','Back again')->>'state','engine','an archived Conversation on the Engine takes a message');
reset role;
select ok((select archived_at is not null and archived_by is not null from public.conversations where id='c8760000-0000-0000-0000-000000000001'),'and the send writes nothing of the row''s old mark (#1098)');
select is((select count(*)::int from public.conversation_archives where conversation_id='c8760000-0000-0000-0000-000000000001'),0,'nor logs a restore: writing is not restoring (#1098)');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000004','a8760000-0000-0000-0000-000000000001','Hi')$$,'42501',null,'a Viewer is refused');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8760000-0000-0000-0000-000000000009','a8760000-0000-0000-0000-000000000001','Hi')->>'note','Omar likes tables.','each sender has their own note');
reset role;
select ok(not has_function_privilege('anon','public.start_engine_conversation(uuid,uuid,uuid,text)','execute'),'nobody signed out may send');
select * from finish();
rollback;
