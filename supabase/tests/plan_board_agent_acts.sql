begin;
create extension if not exists pgtap with schema extensions;
select plan(20);
-- #1385: an AI act on a Plan card is done by the Company's main Agent. The Add-on writes the act a person asks and may
-- withdraw it, never start or end one; the worker reads the open acts with the main Agent and its profile and whether each
-- may still go on, and a Run's grant answers by its hash only while its Run goes on, as the person who asked.
-- The Company's main Agent, as first run makes it, when the seed has none yet.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
 select 'a1385000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','c1385000-0000-0000-0000-000000000001','Lead',true,public.company_engine_profile('10000000-0000-0000-0000-000000000001')
 where not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default);
insert into public.plan_board_acts(id,company_id,board_id,card_id,list_id,act,person_id) values
 ('b1385000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','b1385100-0000-0000-0000-000000000001','b1385200-0000-0000-0000-000000000001',null,
  'summary','20000000-0000-0000-0000-000000000003'),
 ('b1385000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','b1385100-0000-0000-0000-000000000001',null,'b1385300-0000-0000-0000-000000000001',
  'card','20000000-0000-0000-0000-000000000003');
select throws_ok($$insert into public.plan_board_acts(company_id,board_id,card_id,act,person_id) values
 ('10000000-0000-0000-0000-000000000001','b1385100-0000-0000-0000-000000000001','b1385200-0000-0000-0000-000000000001','card','20000000-0000-0000-0000-000000000003')$$,
 '23514',null,'a card made from an image is asked in a list, not on a card');
select throws_ok($$insert into public.plan_board_acts(company_id,board_id,list_id,act,person_id) values
 ('10000000-0000-0000-0000-000000000001','b1385100-0000-0000-0000-000000000001','b1385300-0000-0000-0000-000000000001','cover','20000000-0000-0000-0000-000000000003')$$,
 '23514',null,'and every other act on a card');

grant plan_board to current_user;
grant usage on schema extensions to plan_board;
set local search_path=public,extensions;
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.plan_board_acts),0,'the Add-on reads no other Company''s acts');
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.plan_board_acts),2,'and reads its own Company''s');
select throws_ok($$update public.plan_board_acts set grant_hash=repeat('a',64)$$,'42501',null,'the Add-on writes no grant');
select throws_ok($$update public.plan_board_acts set outcome='refused',ended_at=now()$$,'42501',null,'and ends no Run itself');
select throws_ok($$select * from public.plan_board_act_work()$$,'42501',null,'nor reads the worker''s list');
reset role;

select set_config('test.main',(select id::text from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default),true),
 set_config('test.profile',(select profile from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default),true);
set local role service_role;
select is((select array_agg(row(id,agent_id::text=current_setting('test.main'),profile=current_setting('test.profile'),allowed)::text order by id)
  from public.plan_board_act_work() where company_id='10000000-0000-0000-0000-000000000001'),
 array['(b1385000-0000-0000-0000-000000000001,t,t,t)','(b1385000-0000-0000-0000-000000000002,t,t,t)'],
 'the worker reads each open act with the Company''s main Agent and its profile');
select is((select array_agg(id order by id) from public.plan_board_act_work('b1385000-0000-0000-0000-000000000001') where company_id='10000000-0000-0000-0000-000000000001'),
 array['b1385000-0000-0000-0000-000000000002'::uuid],'and reads on after the last one it read');
reset role;

-- The worker keeps the grant's hash and the Agent it starts with, then hands the grant to the Engine.
update public.plan_board_acts set session='plan-act-1',agent_id=(select id from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default),
 grant_hash=encode(sha256(convert_to('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA','UTF8')),'hex') where id='b1385000-0000-0000-0000-000000000001';
set local role service_role;
select is((select row(act,kind,person_id,role,board_id)::text from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),
 '(b1385000-0000-0000-0000-000000000001,summary,20000000-0000-0000-0000-000000000003,contributor,b1385100-0000-0000-0000-000000000001)',
 'a Run''s grant answers its act, as the Member who asked');
select is((select count(*)::int from public.plan_board_act_granted('BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'another grant answers nothing');
reset role;

-- The Run ended: its grant reaches nothing any more.
update public.plan_board_acts set ended_at=now(),outcome='completed' where id='b1385000-0000-0000-0000-000000000001';
set local role service_role;
select is((select count(*)::int from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'a Run that ended has a grant that answers nothing');
reset role;
update public.plan_board_acts set ended_at=null,outcome=null where id='b1385000-0000-0000-0000-000000000001';

select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select throws_ok($$select * from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')$$,'42501',null,'no person reads a grant');
select throws_ok($$select * from public.plan_board_acts$$,'42501',null,'nor the acts themselves');
reset role;

-- Once the Plan board is off, or its act withdrawn, the grant answers nothing and the worker refuses the act.
update public.company_addons set turned_on=false where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role service_role;
select is((select count(*)::int from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'a grant answers nothing once the Plan board is off');
reset role;
-- Turned on again before the worker read the act: an act asked before that turn-on gets no grant and is refused.
update public.company_addons set turned_on=true,changed_at=now()+interval '1 second' where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role service_role;
select is((select count(*)::int from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'a grant answers nothing for an act asked before the Plan board was turned on again');
select is((select allowed from public.plan_board_act_work() where id='b1385000-0000-0000-0000-000000000001'),false,'and the worker refuses that act');
reset role;
update public.company_addons set changed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and addon='plan-board';
set local role plan_board;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
select lives_ok($$update public.plan_board_acts set withdrawn_at=now() where card_id='b1385200-0000-0000-0000-000000000001'$$,'the Add-on withdraws the acts of a card it deletes');
reset role;
set local role service_role;
select is((select allowed from public.plan_board_act_work() where id='b1385000-0000-0000-0000-000000000001'),false,'the worker reads a withdrawn act as refused');
select is((select count(*)::int from public.plan_board_act_granted('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')),0,'and its grant answers nothing');
reset role;

select * from finish();
rollback;
