begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- #754's state read, read once for all the reader's Agents, and #996: the failure it used to find where only some readers
-- see it is a row a removed feature left, and it names none of them any more (#1092, spec #1089). The Contributor (…03)
-- is shown Maker, Helper, Planner and Scout; Hidden is hidden from them.
--  Maker    its note Run failed on its own old Card: no failure since the old board was switched off (#846)
--  Helper   its note Run failed on Hidden's old Card: no failure
--  Planner  Lead handed it work in the Owner's Conversation and its leg failed: a Handover, removed by #1031, so no failure
--  Scout    it handed work on in the general channel and its follow-up failed: no failure
--  Lead     its last leg there completed, and it has a Run open in its Conversation now: working, and no failure
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile)
 select ('a7540000-0000-0000-0000-0000000000'||lpad(n::text,2,'0'))::uuid,'10000000-0000-0000-0000-000000000001',
  ('f7540000-0000-0000-0000-0000000000'||lpad(n::text,2,'0'))::uuid,name,name,n=1,'co-10000000000000000000000000000001'
 from unnest(array['Lead','Maker','Helper','Planner','Scout','Hidden']) with ordinality x(name,n);
create temp table named(name text primary key, agent uuid) on commit drop;
insert into named select name,id from public.hermes_agents where id::text like 'a7540000-%';
grant select on named to authenticated;
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',agent from named
 where name in ('Maker','Helper','Planner','Scout');
insert into public.work_cards(id,company_id,stage_id,title,agent_id) overriding system value
 select x.id,'10000000-0000-0000-0000-000000000001',(select id from public.work_stages where company_id='10000000-0000-0000-0000-000000000001' order by position limit 1),x.title,n.agent
 from (values (-7541::bigint,'Maker card','Maker'),(-7542,'Hidden card','Hidden')) x(id,title,owner) join named n on n.name=x.owner;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('b7540000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',(select agent from named where name='Lead'),'Lead');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,open_runs,last_message_at)
 select 'b7540000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',agent,'Lead',array['lead-2'],now()-interval '5 minutes'
 from named where name='Lead';

set local session_replication_role=replica;
insert into public.work_comments(id,company_id,card_id,body,author_id,created_at) overriding system value values
 (-7541,'10000000-0000-0000-0000-000000000001',-7541,'@Maker go','20000000-0000-0000-0000-000000000001',now()-interval '2 hours'),
 (-7542,'10000000-0000-0000-0000-000000000001',-7542,'@Helper go','20000000-0000-0000-0000-000000000001',now()-interval '2 hours');
insert into public.note_runs(note_id,company_id,card_id,agent_id,agent_name,session,input,created_at,outcome,closed_at)
 select x.note,'10000000-0000-0000-0000-000000000001',x.note,n.agent,n.name,gen_random_uuid(),'go',now()-interval '2 hours','failed',now()-interval '1 hour'
 from (values (-7541::bigint,'Maker'),(-7542,'Helper')) x(note,who) join named n on n.name=x.who;
insert into public.agent_handovers(company_id,conversation_id,run_id,call_id,from_agent,to_agent,goal,state,target_outcome,target_closed_at,closed_at,created_at)
 select '10000000-0000-0000-0000-000000000001','b7540000-0000-0000-0000-000000000001','lead-1','call-1',
  (select agent from named where name='Lead'),(select agent from named where name='Planner'),'Plan it','failed','failed',
  now()-interval '30 minutes',now()-interval '30 minutes',now()-interval '40 minutes';
insert into public.channel_messages(id,company_id,channel_id,author,person_id,author_name,body,send_key,created_at) overriding system value values
 (-7541,'10000000-0000-0000-0000-000000000001','69000000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000001','عمر','@Scout go',gen_random_uuid(),now()-interval '50 minutes');
insert into public.agent_handovers(company_id,channel_message_id,run_id,call_id,from_agent,to_agent,goal,state,target_outcome,summary,target_closed_at,follow_up_outcome,closed_at,created_at)
 select '10000000-0000-0000-0000-000000000001',-7541,'scout-1','call-2',
  (select agent from named where name='Scout'),(select agent from named where name='Lead'),'Ask Lead','failed','completed','Done',
  now()-interval '25 minutes','failed',now()-interval '20 minutes',now()-interval '45 minutes';
set local session_replication_role=origin;

create function pg_temp.states() returns table(name text, state text) language sql as $$
 select n.name,s.state from public.agent_face_states('10000000-0000-0000-0000-000000000001') s join named n on n.agent=s.agent order by n.name;
$$;
grant execute on function pg_temp.states() to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select * from pg_temp.states()$$,
 $$values ('Helper','idle'),('Hidden','idle'),('Lead','working'),('Maker','idle'),('Planner','idle'),('Scout','idle')$$,
 'the Owner reads no failure: a note Run''s on an old Card, a Handover leg in their Conversation and a follow-up in the general channel are rows of removed features, and its Conversation''s Run is its one work');
select is_empty($$select 1 from public.agent_face_states('10000000-0000-0000-0000-000000000001')
  where failed_at is not null or failed_conversation is not null or failed_channel is not null or failed_card is not null$$,
 'no Agent of the Company names a failure or a place one failed, for any reader');
select is((select last_work_at from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Planner')),null::timestamptz,
 'nor is a Handover leg''s ending the Agent''s work');
select results_eq($$select state,working from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Lead')$$,
 $$values ('working',true)$$,'a Run open in its Conversation is');
select ok((select last_work_at between now()-interval '6 minutes' and now() from public.agent_face_states('10000000-0000-0000-0000-000000000001') where agent=(select agent from named where name='Lead')),
 'and began with that Conversation''s last message');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select results_eq($$select * from pg_temp.states()$$,
 $$values ('Helper','idle'),('Lead','working'),('Maker','idle'),('Planner','idle'),('Scout','idle')$$,
 'the Contributor reads the same of the Agents shown to them, and nothing of Hidden');

select * from finish();
rollback;
