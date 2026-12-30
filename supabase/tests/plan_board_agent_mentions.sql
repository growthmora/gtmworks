begin;
create extension if not exists pgtap with schema extensions;
select plan(37);
-- #1384: a Member mentions an Agent on a Plan card. RS Learning's main Agent is everyone's; "Nour" is picked for the
-- Contributor (…03) alone; the Owner (…01) sees every Agent. The Agents each may mention (plan_board.agent_picks) are
-- the ones public.agent_visible_to shows them. The worker reads open mentions with whether each may still go on, a Run's
-- grant answers by its hash only while its Run goes on, and a person reads the Run behind a comment only while the Agent
-- is shown to them.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a1384000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','c1384000-0000-0000-0000-000000000001','Nour',false,'plan-nour'),
 -- #2940: the Company's main Agent, which the @ list offers first to a person who chose none.
 ('a1384000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','c1384000-0000-0000-0000-000000000002','Mia',true,public.company_engine_profile('10000000-0000-0000-0000-000000000001'));
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1384000-0000-0000-0000-000000000001');
insert into public.plan_board_mentions(id,company_id,board_id,card_id,comment_id,agent_id,person_id) values
 ('b1384000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','b1384100-0000-0000-0000-000000000001','b1384200-0000-0000-0000-000000000001',
  'b1384300-0000-0000-0000-000000000001','a1384000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003'),
 ('b1384000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','b1384100-0000-0000-0000-000000000001','b1384200-0000-0000-0000-000000000001',
  'b1384300-0000-0000-0000-000000000002','a1384000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002');

-- The runner acts as the Add-on's role for this part alone.
grant plan_board to current_user;
grant usage on schema extensions to plan_board;
set local search_path=public,extensions;
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
create temporary table picks on commit drop as select person_id,agent_id from plan_board.agent_picks;
select is((select count(*)::int from plan_board.agents where agent_id='a1384000-0000-0000-0000-000000000001' and name='Nour' and colour is not null),1,
 'the Add-on reads the Company''s Agents with a name and a face''s colour');
-- #2940: and which of them is the Company's main Agent, which a person who chose none is offered first in the @ list.
select is((select array_agg(name order by name) from plan_board.agents where main),array['Mia'::text],
 'the Add-on reads which Agent is the Company''s main one: Mia, and not Nour');
reset role;
select set_eq($$select person_id,agent_id from picks$$,
 $$select m.person_id,a.id from public.members m join public.hermes_agents a on a.company_id=m.company_id
   where m.company_id='10000000-0000-0000-0000-000000000001' and m.removed_at is null and public.agent_visible_to(m.company_id,m.person_id,a.id)$$,
 'each Member may mention exactly the Agents shown to them (ADR 0033 item 5)');
select ok(exists(select 1 from picks where person_id='20000000-0000-0000-0000-000000000003' and agent_id='a1384000-0000-0000-0000-000000000001')
 and not exists(select 1 from picks where person_id='20000000-0000-0000-0000-000000000002' and agent_id='a1384000-0000-0000-0000-000000000001'),
 'an Agent picked for one Member is offered to them and not to another');
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from plan_board.agents where company_id<>'10000000-0000-0000-0000-000000000003')
 +(select count(*)::int from plan_board.agent_picks where company_id<>'10000000-0000-0000-0000-000000000003')
 +(select count(*)::int from public.plan_board_mentions),0,
 'the Add-on reads no other Company''s Agents, picks or mentions');
select throws_ok($$update public.plan_board_mentions set grant_hash=repeat('a',64)$$,'42501',null,'the Add-on writes no grant');
select throws_ok($$select * from public.plan_board_mention_work()$$,'42501',null,'nor reads the worker''s list');
reset role;

set local role service_role;
select is((select array_agg(row(id,allowed)::text order by id) from public.plan_board_mention_work() where agent_id='a1384000-0000-0000-0000-000000000001'),
 array['(b1384000-0000-0000-0000-000000000001,t)','(b1384000-0000-0000-0000-000000000002,f)'],
 'the worker reads both open mentions, the one by a Member the Agent is not picked for as refused');
select is((select array_agg(id order by id) from public.plan_board_mention_work('b1384000-0000-0000-0000-000000000001') where agent_id='a1384000-0000-0000-0000-000000000001'),
 array['b1384000-0000-0000-0000-000000000002'::uuid],'and reads on after the last one it read, so a pass reaches every open mention');
-- The worker keeps the grant's hash, hands the grant to the Engine, then starts the Run: a tool the Engine calls before
-- the Run's start is written is answered already.
update public.plan_board_mentions set session='plan-mention-1',
 grant_hash=encode(sha256(convert_to('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','UTF8')),'hex') where id='b1384000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),1,
 'a grant handed to the Engine answers before the Run''s start is written');
update public.plan_board_mentions set run='run-1',started_at=now() where id='b1384000-0000-0000-0000-000000000001';
select is((select row(mention,person_id,role,card_id)::text from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),
 '(b1384000-0000-0000-0000-000000000001,20000000-0000-0000-0000-000000000003,contributor,b1384200-0000-0000-0000-000000000001)',
 'a started Run''s grant answers its mention, as the Member who asked');
select is((select count(*)::int from public.plan_board_mention_granted('BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'another grant answers nothing');
select is((select count(*)::int from public.plan_board_mention_granted(encode(sha256(convert_to('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','UTF8')),'hex'))),0,
 'nor does the hash it is kept as');
reset role;

-- A started Run is read on the profile it started on, wherever its Agent is moved meanwhile.
update public.plan_board_mentions set profile='ag-started-on' where id='b1384000-0000-0000-0000-000000000001';
set local role service_role;
select is((select profile from public.plan_board_mention_work() where id='b1384000-0000-0000-0000-000000000001'),'ag-started-on',
 'a started Run is followed on the profile it started on');
reset role;

-- The Run behind the comment, read by the page for the person it signed in.
set local role service_role;
select is((select session from public.plan_board_mention_read('10000000-0000-0000-0000-000000000001','b1384000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')),'plan-mention-1',
 'the Owner opens the Run behind the comment');
select is((select count(*)::int from public.plan_board_mention_read('10000000-0000-0000-0000-000000000001','b1384000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002')),0,
 'a Member the Agent is not shown to does not');
reset role;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select throws_ok($$select * from public.plan_board_mention_read('10000000-0000-0000-0000-000000000001','b1384000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')$$,
 '42501',null,'a person''s own client reads no mention past the board''s rules, which are the Add-on''s');
select throws_ok($$select * from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')$$,'42501',null,'no person reads a grant');
select throws_ok($$select * from public.plan_board_mentions$$,'42501',null,'nor the mentions themselves');
reset role;

-- The Run ended: its grant reaches nothing any more.
update public.plan_board_mentions set ended_at=now(),outcome='completed' where id='b1384000-0000-0000-0000-000000000001';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'a Run that ended has a grant that answers nothing');
reset role;
update public.plan_board_mentions set ended_at=null,outcome=null where id='b1384000-0000-0000-0000-000000000001';
-- Nor once the Agent is no longer picked for the Member, or the Plan board is off.
delete from public.member_agent_access where agent_id='a1384000-0000-0000-0000-000000000001';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'nor one whose Agent is no longer picked for its Member');
reset role;
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1384000-0000-0000-0000-000000000001');
update public.company_addons set turned_on=false where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'nor once the Plan board is off');
reset role;
select throws_ok($$update public.plan_board_mentions set outcome='completed' where id='b1384000-0000-0000-0000-000000000002'$$,'23514',null,
 'a mention ends with its time and how it went together');

-- Turned on again before the worker next read it: a mention asked before that turn-on keeps no grant and is refused
-- (#1897), so its old Run's writes cannot pass the gate on the new turn-on.
update public.company_addons set turned_on=true,changed_at=now()+interval '1 second' where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'a mention asked before the Plan board was turned on again keeps no grant');
select is((select allowed from public.plan_board_mention_work() where id='b1384000-0000-0000-0000-000000000001'),false,'and the worker refuses that mention');
reset role;
update public.company_addons set changed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),1,'a mention asked under the current turn-on keeps its grant');
select is((select allowed from public.plan_board_mention_work() where id='b1384000-0000-0000-0000-000000000001'),true,'and the worker lets it go on');
reset role;
-- A deleted comment, card or board withdraws its open mentions in the deleting transaction (#1384): the Add-on may write
-- that and nothing else of a mention, and a withdrawn mention is refused by the worker and its grant answers nothing.
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
select throws_ok($$update public.plan_board_mentions set outcome='refused',ended_at=now()$$,'42501',null,'the Add-on ends no Run itself');
select lives_ok($$update public.plan_board_mentions set withdrawn_at=now() where comment_id='b1384300-0000-0000-0000-000000000001'$$,
 'the Add-on withdraws the mentions of a comment it deletes');
reset role;
set local role service_role;
select is((select allowed from public.plan_board_mention_work() where id='b1384000-0000-0000-0000-000000000001'),false,
 'the worker reads a withdrawn mention as refused');
select is((select count(*)::int from public.plan_board_mention_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'and its grant answers nothing');
reset role;

-- #5563: a rule an Agent made on a board it manages asks another Agent of the board: the mention names the Agent that
-- asked and no person, whoever is shown either Agent, and its Run acts as the mentioned Agent itself.
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
select lives_ok($$insert into public.plan_board_mentions(id,company_id,board_id,card_id,comment_id,agent_id,asked_by_agent) values
 ('b1384000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','b1384100-0000-0000-0000-000000000001','b1384200-0000-0000-0000-000000000001',
  'b1384300-0000-0000-0000-000000000003','a1384000-0000-0000-0000-000000000001','a1384000-0000-0000-0000-000000000002')$$,'the Add-on asks an Agent for another Agent');
reset role;
select throws_ok($$update public.plan_board_mentions set person_id='20000000-0000-0000-0000-000000000003' where id='b1384000-0000-0000-0000-000000000003'$$,'23514',null,
 'a mention is asked by a person or by an Agent, never both');
delete from public.member_agent_access where agent_id='a1384000-0000-0000-0000-000000000001';
update public.plan_board_mentions set session='plan-mention-3',
 grant_hash=encode(sha256(convert_to('CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','UTF8')),'hex') where id='b1384000-0000-0000-0000-000000000003';
set local role service_role;
select is((select allowed from public.plan_board_mention_work() where id='b1384000-0000-0000-0000-000000000003'),true,
 'the worker lets it go on whoever the Agent is picked for');
select is((select row(person_id,agent_id,role)::text from public.plan_board_mention_granted('CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),
 '(a1384000-0000-0000-0000-000000000001,a1384000-0000-0000-0000-000000000001,agent)','its grant answers as the mentioned Agent itself, for nobody');
reset role;
update public.plan_board_mentions set withdrawn_at=now() where id='b1384000-0000-0000-0000-000000000003';
set local role service_role;
select is((select count(*)::int from public.plan_board_mention_granted('CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'withdrawn, as when the mentioned Agent leaves the board, its grant answers nothing');
reset role;
delete from public.hermes_agents where id='a1384000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.plan_board_mentions where id='b1384000-0000-0000-0000-000000000003'),0,'and it goes with the Agent that asked');

select * from finish();
rollback;
