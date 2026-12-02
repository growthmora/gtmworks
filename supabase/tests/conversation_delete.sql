begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
-- #1261. A Member deletes a Conversation of their own once the Engine deleted its session. RS Learning's Dina is shown to
-- the Manager (…02) and a Contributor (…03). The Manager has "Fresh" (an Engine session only, with a line in Waiting on
-- you, a Card that names it and an archive in its history), "Old" (made before #883: the switched-off record still holds
-- a message of it) and "Later"; the Contributor has "Theirs".
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1261000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','c1261000-0000-0000-0000-000000000001','Dina','Writes the posts.',false,'delete-chat');
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001',p,'a1261000-0000-0000-0000-000000000001'
 from unnest(array['20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003']::uuid[]) p;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('e1261000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1261000-0000-0000-0000-000000000001','Dina','session-fresh'),
 ('e1261000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1261000-0000-0000-0000-000000000001','Dina','session-old'),
 ('e1261000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1261000-0000-0000-0000-000000000001','Dina',null),
 ('e1261000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1261000-0000-0000-0000-000000000001','Dina','session-theirs');
insert into public.conversation_messages(company_id,conversation_id,author,person_id,author_name,agent_id,body,send_key,run_id) values
 ('10000000-0000-0000-0000-000000000001','e1261000-0000-0000-0000-000000000002','person','20000000-0000-0000-0000-000000000002','مدير',null,'Old','e1261100-0000-0000-0000-000000000001','old-run');
insert into public.waiting_items(company_id,person_id,kind,title,conversation_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','question','Which offer?','e1261000-0000-0000-0000-000000000001'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','question','Which colour?','e1261000-0000-0000-0000-000000000004');
insert into public.work_cards(company_id,stage_id,title,agent_id,conversation_id) values
 ('10000000-0000-0000-0000-000000000001',3,'Fresh card','a1261000-0000-0000-0000-000000000001','e1261000-0000-0000-0000-000000000001');
insert into public.conversation_archives(company_id,conversation_id,actor_id,action) values
 ('10000000-0000-0000-0000-000000000001','e1261000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','archived');
create function pg_temp.chat(n int) returns uuid language sql as $$ select ('e1261000-0000-0000-0000-00000000000'||n)::uuid $$;
create function pg_temp.kept(n int) returns boolean language sql security definer as $$ select exists(select 1 from public.conversations where id=pg_temp.chat(n)) $$;
create function pg_temp.waiting(n int) returns int language sql security definer as $$ select count(*)::int from public.waiting_items where conversation_id=pg_temp.chat(n) $$;
create function pg_temp.history(n int) returns int language sql security definer as $$ select count(*)::int from public.conversation_archives where conversation_id=pg_temp.chat(n) $$;
create function pg_temp.logged() returns text language sql security definer as $$
 select coalesce(string_agg(format('%s %s %s %s',l.actor_id,l.subject,l.agent_id,l.details::text),' | ' order by l.id),'')
 from public.company_log l where l.source='conversation_deletes' $$;
create function pg_temp.answer(call text) returns text language plpgsql as $$
declare result text;
begin
 execute format('select (%s)::text',call) into result;
 return result;
exception when others then return sqlstate;
end $$;
grant execute on function pg_temp.chat(int),pg_temp.kept(int),pg_temp.waiting(int),pg_temp.history(int),pg_temp.logged(),pg_temp.answer(text) to authenticated,anon;

select ok(not has_function_privilege('anon','public.delete_conversation(uuid,uuid,text,text)','execute')
 and not has_function_privilege('anon','public.conversation_deletable(uuid,uuid)','execute'),'nobody signed out may delete a Conversation or ask whether one can be');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','',true);
select is(pg_temp.answer($$public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(1),'Fresh','session-fresh')$$),'42501','a call with no person is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);

-- Whether it can leave: the person's own, and only one the switched-off record does not name. Asking changes nothing.
select is(public.conversation_deletable('10000000-0000-0000-0000-000000000001',pg_temp.chat(1)),true,'their own Engine Conversation can be deleted');
select ok(pg_temp.kept(1) and pg_temp.waiting(1)=1 and pg_temp.history(1)=1,'asking removes nothing: the row, what waits on it and its history stay');
select is(public.conversation_deletable('10000000-0000-0000-0000-000000000001',pg_temp.chat(2)),false,'one the switched-off record still names cannot leave');
select is(public.conversation_deletable('10000000-0000-0000-0000-000000000001',pg_temp.chat(3)),true,'one with no session yet can be deleted');
select is(public.conversation_deletable('10000000-0000-0000-0000-000000000001',pg_temp.chat(4)),false,'another person''s cannot');
select is(pg_temp.answer($$public.conversation_deletable('10000000-0000-0000-0000-000000000099',pg_temp.chat(1))$$),'42501','in a Company they are not a Member of, the question is refused');

-- Deleting: another person's is refused and left whole; the old one is refused whole, with no log row.
select is(public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(4),'Theirs','session-theirs'),false,'another person''s Conversation is not theirs to delete');
select ok(pg_temp.kept(4) and pg_temp.waiting(4)=1,'and it stays, with what waits on it');
select is(pg_temp.answer($$public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(2),'Old','session-old')$$),'23503','the old one is refused whole');
select ok(pg_temp.kept(2) and pg_temp.logged()='','and nothing of it changed, nor was anything logged');

-- A first message sent from another tab gave it a session after the Engine was asked: refused, and nothing changes.
select is(pg_temp.answer($$public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(1),'Fresh',null)$$),'GW002','a session other than the one deleted is refused');
select ok(pg_temp.kept(1) and pg_temp.waiting(1)=1 and pg_temp.logged()='','and nothing of it changed, nor was anything logged');

-- Their own: one Activity log row with who and the title, then what waits on it, then the row.
select is(public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(1),E'  Plan   the\nlaunch ','session-fresh'),true,'their own Conversation is deleted');
select ok(not pg_temp.kept(1),'its row is gone');
select is(pg_temp.waiting(1),0,'nothing waits on it in Waiting on you');
select is(pg_temp.history(1),0,'its archive history goes with it');
select is((select count(*)::int from public.work_cards where title='Fresh card' and conversation_id is null),1,'the Card that named it stays, naming none');
select is(pg_temp.logged(),'20000000-0000-0000-0000-000000000002 agent a1261000-0000-0000-0000-000000000001 {"title": "Plan the launch", "teller": "20000000-0000-0000-0000-000000000002", "private": true}',
 'one Activity log row: who, where its other events are, and its title alone');
select is(public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(1),'Again','session-fresh'),false,'a second delete finds nothing and logs nothing more');
select is(public.delete_conversation('10000000-0000-0000-0000-000000000001',pg_temp.chat(3),'',null),true,'one with no title the page drew is named by its Agent');

select * from finish();
rollback;
