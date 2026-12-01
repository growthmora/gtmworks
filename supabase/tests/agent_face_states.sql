begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
-- The one state read of #699 (spec #694), worked out from what exists today (#1092, spec #1089): for the reader, every
-- Agent they see is waiting, working, stuck, asleep or idle. RS Learning's Agents, each set up for one case. The
-- Contributor (…03) and the Viewer (…04) are shown Ads, Copy and Writer; SEO is hidden from them. Aleem's Lead is
-- another Company's. The six cases spec #1089 names for a database test are here: a Run open in a Conversation (Ads,
-- and Copy's, whose Run asks its person a question on the Engine: the row's open Run is all a question leaves, since no
-- list holds the Engine's own and the live turn draws it, spec #883); a question waiting on a person (Copy's key wait,
-- the one wait that names an Agent, and the old record's question in Hook, which waits on nobody); a Routine running
-- (Hook's, which the database no longer reads: the web server's held read of the Engine is merged over this answer,
-- #1035, proved by tests/agent-face-states.test.mjs); a team chat turn (Hook's team channel Run, a Channel's row, which
-- a turn today leaves none of: the team chat is the Engine's Bot Chat and gtmworks keeps no message it, ADR 0037); a
-- Run that failed (Writer's, whose row keeps no end); and nothing happening (Lead asleep, New idle).
--  Lead   main, made a month ago, no work since: asleep
--  Ads    a Run open in the Owner's private Conversation (its row holds it): working, to every reader who sees it, and
--         nothing more
--  SEO    a Run open in the Owner's Conversation with it, hidden from the Contributor and the Viewer
--  Copy   waits on the Owner alone for the keys the Company's held Provider key has not given its own profile yet, and
--         works on the Run open in its Conversation, which asks the Owner a question: waiting for the Owner, and working
--         under that state; for the Contributor and the Viewer, working and nothing of the wait
--  Writer its last Run in the Owner's Conversation failed, and waits as that row's unseen Run: a Conversation keeps no
--         end, so no reader is told it is stuck
--  Hook   a row of every removed feature and no work of its own: a Routine the worker last saw running seconds ago and
--         its result, a team channel's Run with its question and a permission request, a question kept for the Owner in
--         its Conversation and on its old Card, a Card's note Run that failed, a failed Handover leg, a request for an
--         Agent, an access request, a change proposal and a learning suggestion: idle, and none of them makes it wait,
--         work or fail for anyone
--  New    made today, no work at all: idle
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile,created_at)
 select ('a6990000-0000-0000-0000-0000000000'||lpad(n::text,2,'0'))::uuid,'10000000-0000-0000-0000-000000000001',
  ('f6990000-0000-0000-0000-0000000000'||lpad(n::text,2,'0'))::uuid,name,name,n=1,'co-10000000000000000000000000000001',
  case when name='Lead' then now()-interval '30 days' else now()-interval '1 hour' end
 from unnest(array['Lead','Ads','SEO','Copy','Writer','Hook','New']) with ordinality x(name,n);
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a6990000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000003','f6990000-0000-0000-0000-000000000099','Lead','General',true,'co-10000000000000000000000000000003');
create temp table named(name text primary key, agent uuid) on commit drop;
insert into named select name,id from public.hermes_agents where id::text like 'a6990000-%' and company_id='10000000-0000-0000-0000-000000000001';
grant select on named to authenticated;
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001',p,agent from named
 cross join unnest(array['20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004']::uuid[]) p
 where name in ('Ads','Copy','Writer');

-- The Company holds a Provider key, and Copy's own profile waits for it: the one wait that names an Agent today.
insert into public.company_key_holds(company_id,provider,held) values ('10000000-0000-0000-0000-000000000001','openrouter',true);
insert into public.agent_key_waits(agent_id,company_id) select agent,'10000000-0000-0000-0000-000000000001' from named where name='Copy';
-- The team channel the Channels feature wrote, with the Owner in it.
insert into public.channels(id,company_id,kind,name,created_by,create_key) values
 ('c6990000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','team','Launch','20000000-0000-0000-0000-000000000001',gen_random_uuid());
insert into public.channel_people(channel_id,company_id,person_id) values
 ('c6990000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');
-- Each Agent's Conversation with the Owner, and the Run its row holds or held. Copy's Run asks the Owner a question on
-- the Engine, which the row does not record: an open Run is all a question leaves (spec #883).
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,open_runs,last_message_at,unseen_run) values
 ('b6990000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='Ads'),'Ads',array['ads-1'],now()-interval '2 minutes',null),
 ('b6990000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='SEO'),'SEO',array['seo-1'],now()-interval '1 minute',null),
 ('b6990000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='Writer'),'Writer','{}',now()-interval '1 hour','written-1'),
 ('b6990000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='Hook'),'Hook','{}',now()-interval '2 hours',null),
 ('b6990000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='Copy'),'Copy',array['copy-1'],now()-interval '3 minutes',null);
create temp table chat(name text primary key, id uuid) on commit drop;
insert into chat select agent_name,id from public.conversations where id::text like 'b6990000-%';
grant select on chat to authenticated;

-- Hook's old Card, and the rows every removed feature left behind.
insert into public.work_cards(id,company_id,stage_id,title,agent_id) overriding system value
 select -6991,'10000000-0000-0000-0000-000000000001',(select id from public.work_stages where company_id='10000000-0000-0000-0000-000000000001' order by position limit 1),'Hook card',agent
 from named where name='Hook';
set local session_replication_role=replica;
-- A Routine the worker last saw running seconds ago, and its result from two days ago.
insert into public.routine_runs_open(company_id,agent_id,profile,routine_id,started_at,seen_at)
 select '10000000-0000-0000-0000-000000000001',agent,'ag-'||md5('hook'),'abcdef',now()-interval '5 minutes',now()-interval '10 seconds' from named where name='Hook';
insert into public.routine_results(company_id,agent_id,profile,routine_id,session_id,ended_at)
 select '10000000-0000-0000-0000-000000000001',agent,'ag-'||md5('hook'),'abcdef','s-hook',now()-interval '2 days' from named where name='Hook';
-- A team channel's message that called Hook, its Run still open, the question it asked and a permission it requested.
insert into public.channel_messages(id,company_id,channel_id,author,person_id,author_name,body,send_key,created_at) overriding system value values
 (-6991,'10000000-0000-0000-0000-000000000001','c6990000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000001','عمر','@Hook the spring copy',gen_random_uuid(),now()-interval '150 minutes');
insert into public.channel_runs(message_id,ordinal,company_id,channel_id,agent_id,agent_name,session,input,created_at)
 select -6991,1,'10000000-0000-0000-0000-000000000001','c6990000-0000-0000-0000-000000000001',agent,'Hook',gen_random_uuid(),'go',now()-interval '150 minutes' from named where name='Hook';
insert into public.reply_cards(company_id,channel_message_id,channel_ordinal,run_id,call_id,kind,title,content,state) values
 ('10000000-0000-0000-0000-000000000001',-6991,1,'hook-run','q1','question','Which audience?','{"question":"Which audience?","choices":["New","Old"],"multiple":false}','open');
insert into public.channel_permissions(company_id,channel_id,message_id,run_id,request_id,title,content,state) values
 ('10000000-0000-0000-0000-000000000001','c6990000-0000-0000-0000-000000000001',-6991,'hook-run','p1','Post it','{"description":"Post it","command":"post","choices":["once","deny"]}','open');
-- A question the old Conversation record kept for the Owner, on Hook's Conversation and on its old Card, a learning
-- suggestion, and the requests for an Agent, to open one and to change its settings.
insert into public.waiting_items(company_id,person_id,kind,title,card_id,conversation_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','question','Which day?',-6991,(select id from chat where name='Hook'));
insert into public.agent_rules(id,company_id,agent_id,body,said_by,conversation_id,run_id,call_id,suggestion)
 select 'd6990000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',agent,'Say “launch” not “go live”','20000000-0000-0000-0000-000000000001',(select id from chat where name='Hook'),'hook-run','call-rule','pending'
 from named where name='Hook';
insert into public.waiting_items(company_id,person_id,kind,title,agent_rule_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','rule_suggestion','A new rule','d6990000-0000-0000-0000-000000000001');
insert into public.lead_agent_requests(company_id,conversation_id,run_id,call_id,asked_by,asked_with,agent_name,job,apps,state)
 select '10000000-0000-0000-0000-000000000001',(select id from chat where name='Hook'),'hook-run','call-1','20000000-0000-0000-0000-000000000001','Writer','Writer two','Write more',array['Writer'],'waiting'
 from named where name='Hook';
insert into public.agent_access_requests(company_id,conversation_id,run_id,call_id,agent_id,asked_by,named_to,state)
 select '10000000-0000-0000-0000-000000000001',(select id from chat where name='Hook'),'hook-run','call-2',o.agent,'20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','offered'
 from named o where o.name='SEO';
insert into public.agent_change_proposals(company_id,conversation_id,run_id,call_id,agent_id,proposed_by,asked_by,change,value,reason)
 select '10000000-0000-0000-0000-000000000001',(select id from chat where name='Hook'),'hook-run','call-3',agent,agent,'20000000-0000-0000-0000-000000000001','instructions','"Be brief."','A new instruction'
 from named where name='Hook';
-- A Card's note that called Hook and failed, and a Handover leg to it that failed.
insert into public.work_comments(id,company_id,card_id,body,author_id,created_at) overriding system value values
 (-6991,'10000000-0000-0000-0000-000000000001',-6991,'@Hook go','20000000-0000-0000-0000-000000000001',now()-interval '61 minutes');
insert into public.note_runs(note_id,company_id,card_id,agent_id,agent_name,session,input,created_at,outcome,closed_at)
 select -6991,'10000000-0000-0000-0000-000000000001',-6991,agent,'Hook',gen_random_uuid(),'go',now()-interval '60 minutes','failed',now()-interval '59 minutes'
 from named where name='Hook';
insert into public.agent_handovers(company_id,conversation_id,run_id,call_id,from_agent,to_agent,goal,state,target_outcome,target_closed_at,closed_at,created_at)
 select '10000000-0000-0000-0000-000000000001',(select id from chat where name='Hook'),'lead-1','call-4',
  (select agent from named where name='Lead'),agent,'Plan it','failed','failed',now()-interval '30 minutes',now()-interval '30 minutes',now()-interval '40 minutes'
 from named where name='Hook';
set local session_replication_role=origin;

create function pg_temp.states() returns table(name text, state text) language sql as $$
 select n.name,s.state from public.agent_face_states('10000000-0000-0000-0000-000000000001') s join named n on n.agent=s.agent order by n.name;
$$;
grant execute on function pg_temp.states() to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select * from pg_temp.states()$$,
 $$values ('Ads','working'),('Copy','waiting'),('Hook','idle'),('Lead','asleep'),('New','idle'),('SEO','working'),('Writer','idle')$$,
 'the Owner reads each Agent''s one state: waiting before working, an open Conversation Run is work, a failed Run of one is no failure, a new Agent never sleeps');
select is_empty($$select 1 from public.agent_face_states('10000000-0000-0000-0000-000000000001')
  where failed_at is not null or failed_conversation is not null or failed_channel is not null or failed_card is not null$$,
 'no stored row of a removed feature is a failure: a Channel''s Run, a Card''s note, a Handover''s leg and a Handover''s follow-up name none');
select results_eq($$select working,waiting,state from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Ads')$$,
 $$values (true,false,'working')$$,'an Agent with a Run open in a Conversation works, and nothing waits on the reader of it');
select ok((select last_work_at between now()-interval '3 minutes' and now() from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Ads')),
 'and that Run began with its Conversation''s last message');
select results_eq($$select state,waiting,working from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Copy')$$,
 $$values ('waiting',true,true)$$,
 'an Agent that waits on the reader for its keys and works on the Run open in its Conversation reads waiting, and working under it: the one state comes before the other, and a Run that asks its person a question is no different (spec #883)');
select ok((select last_work_at is null and created_at < now()-interval '7 days' from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Lead')),
 'Lead has done nothing since it was made a month ago');
select results_eq($$select state,working,waiting from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Hook')$$,
 $$values ('idle',false,false)$$,
 'a Routine the worker saw running, a team channel''s open Run, a kept question, a rule suggestion, a request and a change proposal wait on nothing and work on nothing');
select is((select last_work_at from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Hook')),null::timestamptz,
 'nor does a Routine''s finished result count as work');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select results_eq($$select * from pg_temp.states()$$,
 $$values ('Ads','working'),('Copy','working'),('Lead','asleep'),('Writer','idle')$$,
 'the Contributor reads the Agents shown to them: busy in the Owner''s Conversation, nothing of the Owner''s wait for keys, and no failure');
select results_eq($$select state,waiting,working from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Copy')$$,
 $$values ('working',false,true)$$,'the Agent waiting for its keys is working for the Contributor, and its wait names nobody but the Owner');
select results_eq($$select waiting,failed_at,failed_conversation,failed_channel,failed_card from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Ads')$$,
 $$values (false,null::timestamptz,null::uuid,null::uuid,null::bigint)$$,'of the Owner''s private Conversation the Contributor learns only that Ads is busy');
select is_empty($$select 1 from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='SEO')$$,
 'nothing about SEO, hidden from the Contributor');
select is(public.wake_agent('10000000-0000-0000-0000-000000000001',(select agent from named where name='SEO')),false,'an Agent hidden from the reader is not woken');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select results_eq($$select * from pg_temp.states()$$,
 $$values ('Ads','working'),('Copy','working'),('Lead','asleep'),('Writer','idle')$$,
 'the Viewer reads the Agents shown to them, and nothing waits on a Viewer');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is_empty($$select * from public.agent_face_states('10000000-0000-0000-0000-000000000003')$$,'a person outside Aleem learns nothing of its Agents');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select results_eq($$select agent,state from public.agent_face_states('10000000-0000-0000-0000-000000000003')$$,
 $$values ('a6990000-0000-0000-0000-000000000099'::uuid,'idle')$$,'a member of Aleem reads its Lead');
select set_config('request.jwt.claim.sub','',true);
select is_empty($$select * from public.agent_face_states('10000000-0000-0000-0000-000000000001')$$,'nor does a caller with no session');

-- Opening where a Run failed clears nothing: the face names no failure to clear. Opening an Agent's chat wakes it for
-- that reader alone.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.see_agent_failure('10000000-0000-0000-0000-000000000001',conversation=>(select id from chat where name='Writer')),0,
 'opening the Conversation where Writer''s Run failed clears no failure, and Writer stays idle');
select is(public.see_agent_failure('10000000-0000-0000-0000-000000000001',conversation=>(select id from chat where name='Writer'),channel=>'c6990000-0000-0000-0000-000000000001'),0,
 'two places at once clear nothing');
select is(public.wake_agent('10000000-0000-0000-0000-000000000001',(select agent from named where name='Lead')),true,'the Owner opens Lead''s chat');
select is((select state from pg_temp.states() where name='Lead'),'idle','and Lead is awake for them');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select state from pg_temp.states() where name='Lead'),'asleep','and still asleep for the Contributor');
select set_config('request.jwt.claim.sub','',true);
select is(public.wake_agent('10000000-0000-0000-0000-000000000001',(select agent from named where name='Lead')),false,'nor wakes an Agent with no session');

-- The previous release's read still answers on this schema, in its own shape: it lists no stored question on Hook's old
-- Card, as #1093's list leaves it out.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select running,waiting_mine from public.agent_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Hook')$$,
 $$values (false,false)$$,'the previous release''s agent_states keeps its columns, and waits on no stored question (#1093)');
select * from finish();
rollback;
