begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
-- #3122: who stopped a Team chat Turn and who answered its prompt are kept with the Bot Chat session the Engine answered from,
-- and read back only for the session the page draws. One Agent has two sessions, as an Agent moved to another profile has
-- (#2957): a stop and an answer the first took name nothing in the second, and the second's own receipts are kept beside the
-- first's, though it numbers its Turns from the start again. A receipt kept before the session was named (the previous
-- release's writers, which leave it empty) is read beside either session's, as before. RS Learning: 1 Owner, 2 Manager,
-- 4 Viewer.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a3122000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f3122000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001');

set local role service_role;
-- The first session: the Owner stops its third Turn and answers its prompt.
select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',3,'chat-old');
select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','6483cea2b7','chat-old');
-- The second session numbers its Turns from the start again: the Manager stops its third Turn a moment later.
select lives_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',3,'chat-new')$$,'the second session''s stop of a Turn with the same number is written');
select is((select count(*)::int from public.team_chat_stops where agent_id='a3122000-0000-0000-0000-000000000001' and execution_generation=3),2,'and kept beside the first session''s: the old receipt never holds its key');
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',4,'chat/../x')$$,'22023','teamChatStopInvalid','a session that is no Engine id of a chat is refused');
select throws_ok($$select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','aa11','chat new')$$,'22023','teamChatAnswerInvalid','for an answer too');
-- The previous release's writers keep a receipt with no session.
select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',1);
select public.write_team_chat_answer('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','bb22');
reset role;

-- A reader of the second session's page: the Viewer reads, as every Member who sees the Agent does.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select array_agg(name order by stopped_at,name) from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-new') where execution_generation=3),
 (select array_agg(name) from public.people where id='20000000-0000-0000-0000-000000000002'),'the second session''s page reads its own stop and not the first session''s name');
select ok(not exists(select 1 from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-new') s join public.people p on p.name=s.name where p.id='20000000-0000-0000-0000-000000000001'),'nowhere in the second session is the name of who stopped in the first');
select ok(not exists(select 1 from public.team_chat_answers_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-new') where prompt_id='6483cea2b7'),'nor who answered in the first');
select is((select count(*)::int from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001',array['6483cea2b7'],'chat-new')),0,'and the prompt''s id read in the second session names nobody');
-- The first session's page reads its own.
select is((select name from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-old') where execution_generation=3),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'the first session''s page reads who stopped in it');
select is((select name from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001',array['6483cea2b7'],'chat-old')),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'and who answered in it');
-- A receipt kept with no session is read as before: beside either session's, and by the previous release's readers, which read
-- every receipt of the Agent.
select ok(exists(select 1 from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-new') where execution_generation=1)
 and exists(select 1 from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-old') where execution_generation=1),'a stop kept with no session is read in either session');
select ok(exists(select 1 from public.team_chat_answers_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01','chat-new') where prompt_id='bb22'),'so is an answer');
select is((select count(*)::int from public.team_chat_stops_since('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001','2000-01-01')),3,'the previous release''s reader reads every stop of the Agent');
select is((select name from public.team_chat_answers_of('10000000-0000-0000-0000-000000000001','a3122000-0000-0000-0000-000000000001',array['bb22'])),
 (select name from public.people where id='20000000-0000-0000-0000-000000000002'),'and its answer reader names an answer kept with no session');
reset role;
select * from finish();
rollback;
