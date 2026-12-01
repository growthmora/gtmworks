begin;
create extension if not exists pgtap with schema extensions;
select plan(23);
-- #16, #1093: "Waiting on you" lists the waiting items addressed to the reader, of kinds still drawn, and the Agents
-- waiting for their keys; the old board's approval, the three request queues, a stored question, hand or permission, the
-- rule record, a Channel's item and a note's mention are no rows of it, also where an install holds them. Two Members of
-- RS Learning: Omar (Owner) and the Manager, each with a Conversation. The test brings its own Agent and both
-- Conversations, so it needs no fixture.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('61000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-0000000000f1','Lead','Marketing lead',false,'waiting') on conflict do nothing;
insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'61000000-0000-0000-0000-000000000001' from public.members where company_id='10000000-0000-0000-0000-000000000001' and removed_at is null and role<>'owner' on conflict do nothing;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('62000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000001','Lead') on conflict do nothing;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('62000000-0000-0000-0000-0000000000f2','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','61000000-0000-0000-0000-000000000001','Lead') on conflict do nothing;

-- What a person can act on today: an item of a kind the list draws, for its own person.
select ok(public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','test_kind','Which offer goes first?','',null,'62000000-0000-0000-0000-000000000001','Lead')>0,'an item for Omar, of a kind the list draws');
select ok(public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','test_kind','Approve the budget split?','',null,'62000000-0000-0000-0000-0000000000f2','Lead')>0,'an item for the Manager');
select ok(public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','test_kind','By the Card','',1)>0,'and an item tied to a Card, as the browser journey makes one');
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values ('61000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-0000000000f2','Hidden','Hidden from the Manager',false,'waiting-hidden');
insert into public.work_cards(company_id,stage_id,title,agent_id) select company_id,id,'A Card hidden from the Manager','61000000-0000-0000-0000-000000000002' from public.work_stages where company_id='10000000-0000-0000-0000-000000000001' order by position,id limit 1;
select ok(public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','test_kind','On a hidden Card','',(select id from public.work_cards where title='A Card hidden from the Manager'))>0,'an item tied to a Card whose Agent is hidden from the Manager');
insert into public.work_comments(company_id,card_id,body,author_id) values ('10000000-0000-0000-0000-000000000001',(select id from public.work_cards where title='A Card hidden from the Manager'),'@مدير see this','20000000-0000-0000-0000-000000000001');
select ok(exists(select 1 from public.waiting_items where title='A Card hidden from the Manager' and kind='mention' and person_id='20000000-0000-0000-0000-000000000002'),'the note puts a mention item on its hidden Card');
select throws_ok($$select public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','test_kind','Not hers','',null,'62000000-0000-0000-0000-0000000000f2')$$,'P0002','conversation not found','an item goes to its Conversation''s person only');
update public.waiting_items set created_at=now()+interval '2 minutes' where title='Which offer goes first?';
update public.waiting_items set created_at=now()+interval '1 minute' where title='By the Card';

-- What a removed feature left, written straight into the database as an earlier release wrote it: a stored question, a
-- rule suggestion and a Channel mention for Omar; the old board's approval is in the seed's review Card.
select ok(public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','question','Which tone for the launch?','',null,'62000000-0000-0000-0000-000000000001','Lead')>0,'a stored question is kept where it was written');
insert into public.agent_rules(id,company_id,agent_id,body,said_by,said_at,conversation_id,run_id,call_id,suggestion) values
 ('63000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000001','Write in a light dialect','20000000-0000-0000-0000-000000000001',now(),'62000000-0000-0000-0000-000000000001','waiting-rule','call-0','pending');
insert into public.waiting_items(company_id,person_id,kind,title,body,asked_by,agent_rule_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','rule_suggestion','Write in a light dialect','Lead','Omar','63000000-0000-0000-0000-000000000001');
insert into public.channel_messages(company_id,channel_id,author,person_id,author_name,body,send_key) values
 ('10000000-0000-0000-0000-000000000001','69000000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000001','Omar','@Lead the launch is ready',gen_random_uuid());
insert into public.waiting_items(company_id,person_id,kind,title,body,asked_by,channel_message_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','channel_mention','general','the launch is ready','Lead',(select max(id) from public.channel_messages));
insert into public.lead_agent_requests(company_id,conversation_id,run_id,call_id,asked_by,asked_with,agent_name,job,apps,state) values
 ('10000000-0000-0000-0000-000000000001','62000000-0000-0000-0000-0000000000f2','waiting-ask','call-0','20000000-0000-0000-0000-000000000002','Someone for the blog','Blog Writer','Writes the blog.','{}','waiting');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select string_agg(kind||':'||title,' | ' order by created_at desc) from public.waiting_list('10000000-0000-0000-0000-000000000001')),'test_kind:Which offer goes first? | test_kind:By the Card','Omar reads his own drawn items, newest first');
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001') where kind in ('approval','agent_request','agent_access','agent_change','channel_mention','channel_question','channel_hand','channel_permission','mention','question','hand','permission','rule_suggestion')),0,
 'nor the approval, the requests, the stored cards, the rule suggestion, the Channel item or the note mention');
select is((select count(*)::int from public.waiting_items),5,'Omar reads only his own rows: the Manager''s item and request are not his');
select throws_ok($$select public.add_waiting_item('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','test_kind','Spam','',null,'62000000-0000-0000-0000-0000000000f2')$$,'42501',null,'a Member cannot add an item');
select throws_ok($$update public.waiting_items set resolved_at=now()$$,'42501',null,'a Member cannot clear an item by hand');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select string_agg(kind||':'||title,' | ') from public.waiting_list('10000000-0000-0000-0000-000000000001')),'test_kind:Approve the budget split?','the Manager reads only their own drawn item');
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001') where title='On a hidden Card'),0,'the item on a Card whose Agent is hidden stays out of the Manager''s list');
select is((select count(*)::int from public.waiting_items where title='On a hidden Card'),0,'and out of their table read');
select is((select count(*)::int from public.waiting_items where title='A Card hidden from the Manager' and kind='mention'),0,'nor does a note mention on that Card reach them');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001')),0,'a Viewer has nothing waiting');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001')),0,'and neither does a Member the item does not name');

-- Acting where an item came from clears it, and only it.
reset role;
insert into public.conversation_messages(company_id,conversation_id,author,person_id,author_name,body,send_key,run_id) values ('10000000-0000-0000-0000-000000000001','62000000-0000-0000-0000-000000000001','person','20000000-0000-0000-0000-000000000001','عمر','The early-price offer','62000000-0000-0000-0000-00000000aaa1','waiting-test-run');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select string_agg(kind||':'||title,' | ') from public.waiting_list('10000000-0000-0000-0000-000000000001')),'test_kind:By the Card','a reply in the Conversation clears the item that names it');
select public.change_work_card('10000000-0000-0000-0000-000000000001',1,'comment',jsonb_build_object('body','Done'));
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001')),0,'a change on the Card clears its item, and the stored question and approval were never rows');
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001') where kind='question'),0,'an answered question is no row of the list either');

-- A Channel's item is still its person's own row in the table, and the list leaves it out.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.waiting_items where kind='channel_mention'),1,'the Channel item stays where it was written');
select is((select count(*)::int from public.waiting_list('10000000-0000-0000-0000-000000000001') where kind='channel_mention'),0,'and is no row of "Waiting on you"');
select * from finish();
rollback;
