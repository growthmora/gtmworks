begin;
create extension if not exists pgtap with schema extensions;
select plan(24);
-- #5938: what the plugin says of a Company's Pauses is kept once, whoever reads it first; every Member reads what stands of the
-- Agents they see; and a Pause the main Agent pressed by itself is an alert for as long as it stands.
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','contributor');
update public.hermes_agents set is_default=false where company_id='10000000-0000-0000-0000-000000000002';
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5938000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','f5938000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000002'),
 ('a5938000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','f5938000-0000-0000-0000-000000000002','Hidden',false,'ag-a5938000000000000000000000000002');
create temporary table now_is as select extract(epoch from now())::double precision as at;
create function pg_temp.keep(read_at double precision, standing text, said text) returns boolean language sql as
 $$select public.keep_agent_pauses('10000000-0000-0000-0000-000000000002',(select at from now_is)+read_at,standing::jsonb,
  replace(said,'AT',((select at from now_is)-5)::text)::jsonb)$$;
create function pg_temp.lines() returns table(action text,actor text,agent uuid,reason text) language sql as
 $$select action,actor_kind||' '||coalesce(actor_name,''),agent_id,details->>'reason' from public.company_log
  where company_id='10000000-0000-0000-0000-000000000002' and action ~ '^agents?_(paused|resumed)$' order by id$$;

select is(pg_temp.keep(0,'[]','[]'),false,'a Company whose Agents were never paused changes nothing');
select is((select count(*) from public.agent_pauses where company_id='10000000-0000-0000-0000-000000000002'),0::bigint,'and is given no row');
select is(pg_temp.keep(1,'[{"id":"p1","scope":"team","person":"20000000-0000-0000-0000-000000000001","reason":"too many ads","at":1000}]',
 '[{"seq":1,"id":"l1","act":"pause","scope":"team","person":"20000000-0000-0000-0000-000000000001","reason":"too many ads","at":AT}]'),true,'a press changes what people see');
select is(pg_temp.keep(2,'[{"id":"p1","scope":"team","person":"20000000-0000-0000-0000-000000000001","reason":"too many ads","at":1000}]',
 '[{"seq":1,"id":"l1","act":"pause","scope":"team","person":"20000000-0000-0000-0000-000000000001","reason":"too many ads","at":AT}]'),false,'read again, it changes nothing');
select results_eq('select action,agent,reason from pg_temp.lines()',$$values ('agents_paused',null::uuid,'too many ads')$$,'one line, with its reason');
select matches((select actor from pg_temp.lines()),'^person ','in the person''s name');
select is((select count(*) from public.company_alerts where kind='paused'),0::bigint,'a person''s Pause is no alert');
select is(pg_temp.keep(0,'[]','[]'),false,'an answer from before it changes nothing');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is(public.company_pauses('10000000-0000-0000-0000-000000000002')#>>'{0,reason}','too many ads','a Contributor reads why');
select isnt(public.company_pauses('10000000-0000-0000-0000-000000000002')#>>'{0,by}',null,'and who');
select is(public.company_pauses('10000000-0000-0000-0000-000000000003'),null,'and nothing of a Company that is not theirs');
select throws_ok('select * from public.agent_pauses','42501',null,'the table itself is not theirs to read');
reset role;

select is(pg_temp.keep(3,'[{"id":"p2","scope":"ag-a5938000000000000000000000000002","person":null,"reason":"it posts twice","at":1000}]',
 '[{"seq":2,"id":"l2","act":"lift","scope":"team","person":"20000000-0000-0000-0000-000000000001","reason":"","at":AT},{"seq":3,"id":"l3","act":"pause","scope":"ag-a5938000000000000000000000000002","person":null,"reason":"it posts twice","at":AT}]'),true,'a lift, and the main Agent''s own Pause');
select results_eq('select action,actor,agent,reason from pg_temp.lines() offset 2',$$values ('agent_paused','agent Lead','a5938000-0000-0000-0000-000000000002'::uuid,'it posts twice')$$,'its line is in the main Agent''s name');
select results_eq($$select reason,names from public.company_alerts where kind='paused' and ended_at is null$$,$$values ('agent',array['Lead','Hidden','it posts twice'])$$,'and the Administrators are told');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is(public.company_pauses('10000000-0000-0000-0000-000000000002'),'[]'::jsonb,'a Contributor is not told of an Agent they do not see');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.company_pauses('10000000-0000-0000-0000-000000000002')#>>'{0,name}','Hidden','an Administrator is');
select is(public.company_pauses('10000000-0000-0000-0000-000000000002')#>>'{0,by}',null,'and that no person pressed it');
reset role;

-- An Agent made a moment ago is not in the list yet: its line waits, and is written once the Agent is there.
select is(pg_temp.keep(4,'[]','[{"seq":4,"id":"l4","act":"pause","scope":"ag-new","person":null,"reason":"x","at":AT}]'),true,'the lift');
select is((select seq from public.agent_pauses where company_id='10000000-0000-0000-0000-000000000002'),3::bigint,'the line of an Agent not known yet waits');
select is((select count(*) from public.company_alerts where kind='paused' and ended_at is null),0::bigint,'the alert ends with the Pause');
select is(pg_temp.keep(5,'[]','[{"seq":4,"id":"l4","act":"pause","scope":"ag-new","person":null,"reason":"x","at":1000}]'),false,'and one of an Agent long gone is passed over');

-- A reason that looks like a secret is kept nowhere.
select is(pg_temp.keep(6,'[{"id":"p5","scope":"team","person":null,"reason":"Desk password: hunter2hunter2","at":1000}]',
 '[{"seq":5,"id":"l5","act":"pause","scope":"team","person":null,"reason":"Desk password: hunter2hunter2","at":AT}]'),true,'a Pause whose reason looks like a secret stands');
select is((select count(*) from (select to_jsonb(p)::text t from public.agent_pauses p union all select to_jsonb(a)::text from public.company_alerts a union all select to_jsonb(l)::text from public.company_log l) kept where t like '%hunter2%'),0::bigint,'and the reason is in no line, alert or log');
select * from finish();
rollback;
