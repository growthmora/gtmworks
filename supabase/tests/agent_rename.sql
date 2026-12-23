begin;
create extension if not exists pgtap with schema extensions;
select plan(20);
-- #1569: an Agent renamed from its page in Settings. A Manager and up who sees the Agent renames it; the name is trimmed,
-- 1 to 64 characters, nothing like a secret and no other Agent's of the Company (without case); one row of the Company log
-- names the person, the old name and the new one; a name the Agent has already writes nothing.
-- RS Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; Aleem (…0003) is another Company.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-0000000000c1','FAQ Tuesday',false,'ab-faq'),
 ('e1000000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-0000000000c2','Writer',false,'ab-writer'),
 ('e1000000-0000-0000-0000-0000000000c3','10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-0000000000c3','Elsewhere',false,'ab-elsewhere');
insert into public.member_agent_access(company_id,person_id,agent_id)
 select '10000000-0000-0000-0000-000000000001',('20000000-0000-0000-0000-00000000000'||n)::uuid,'e1000000-0000-0000-0000-0000000000c1' from generate_series(2,4) n;
create function pg_temp.rename_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(actor_id,details) order by id),'[]') from public.company_log
  where action='agent_setting_changed' and details->>'field'='name';
$$;
create function pg_temp.name_of(agent uuid) returns text language sql security definer as $$ select name from public.hermes_agents where id=agent $$;
grant execute on function pg_temp.rename_rows() to authenticated, service_role;
grant execute on function pg_temp.name_of(uuid) to authenticated, service_role;
-- #4165: one Conversation of each Agent still linked, and one whose Agent was removed (agent_id is null).
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,last_message_at,read_at) values
 ('c4165000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','FAQ Tuesday','2026-01-02 03:04:05+00','2026-01-03 04:05:06+00'),
 ('c4165000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c2','Writer','2026-01-02 03:04:05+00',null),
 ('c4165000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',null,'Removed Agent','2026-01-02 03:04:05+00',null);

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','Docs Desk','20000000-0000-0000-0000-000000000002')$$,'42501',null,'a signed-in person cannot rename in the database alone');
select lives_ok($$select public.check_agent_name('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1',' Docs Desk ')$$,'a Manager''s name passes the checks');
reset role;
set local role service_role;
select is(public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','  Docs Desk ','20000000-0000-0000-0000-000000000002'),'Docs Desk','a Manager renames the Agent, the name trimmed');
select is(pg_temp.name_of('e1000000-0000-0000-0000-0000000000c1'),'Docs Desk','gtmworks keeps the new name');
reset role;
select is((select agent_name from public.conversations where id='c4165000-0000-0000-0000-000000000001'),'Docs Desk','the renamed Agent''s Conversations hold the new name');
select is((select agent_name from public.conversations where id='c4165000-0000-0000-0000-000000000002'),'Writer','another Agent''s Conversation keeps its name');
select is((select agent_name from public.conversations where id='c4165000-0000-0000-0000-000000000003'),'Removed Agent','a removed Agent''s Conversation keeps the name it has');
select is((select last_message_at='2026-01-02 03:04:05+00'::timestamptz and read_at='2026-01-03 04:05:06+00'::timestamptz from public.conversations where id='c4165000-0000-0000-0000-000000000001'),true,'the rename changes neither last_message_at nor the read mark');
select is((select last_message_at='2026-01-02 03:04:05+00'::timestamptz and read_at is null from public.conversations where id='c4165000-0000-0000-0000-000000000002'),true,'nor another Conversation''s');
set local role service_role;
select is(pg_temp.rename_rows(),jsonb_build_array(jsonb_build_array('20000000-0000-0000-0000-000000000002',
 jsonb_build_object('agent_name','Docs Desk','field','name','old','FAQ Tuesday','new','Docs Desk'))),'one row names the Manager, the old name and the new one');
select is(public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','Docs Desk','20000000-0000-0000-0000-000000000002'),'Docs Desk','the name it has already');
select is(jsonb_array_length(pg_temp.rename_rows()),1,'is no second row');
reset role;
set local role authenticated;
select throws_ok($$select public.check_agent_name('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1',' WRITER ')$$,'23505','agentNameTaken','another Agent''s name, in any case, is refused');
select lives_ok($$select public.check_agent_name('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','Elsewhere')$$,'another Company''s Agent''s name is free');
reset role;
set local role service_role;
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','writer','20000000-0000-0000-0000-000000000002')$$,'23505','agentNameTaken','and the rename refuses it too');
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','   ','20000000-0000-0000-0000-000000000002')$$,'22023','agentNameInvalid','an empty name is refused');
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1',repeat('x',65),'20000000-0000-0000-0000-000000000002')$$,'22023','agentNameInvalid','a name over 64 characters is refused');
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','sk-'||repeat('A',30),'20000000-0000-0000-0000-000000000002')$$,'22023','agentNameInvalid','a name like a key is refused');
select throws_ok($$select public.rename_agent('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-0000000000c1','Mine','20000000-0000-0000-0000-000000000003')$$,'42501','agentSettingNotAllowed','a Contributor may not rename');
select is(pg_temp.name_of('e1000000-0000-0000-0000-0000000000c1')||' '||jsonb_array_length(pg_temp.rename_rows()),'Docs Desk 1','no refusal changed the name or wrote a row');
select * from finish();
rollback;
