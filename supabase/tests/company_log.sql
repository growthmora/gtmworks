begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
-- One log for the Company (#11). Seed people: Omar owns every Company; 0004 is a Viewer of RS Learning only; 0005 is a
-- Contributor of RS Learning and Aleem.
-- The old board's part of this test left with its tables (#1296).
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);

-- A Member change writes a row with the Member and what changed.
update public.members set grant_money_figures=true where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select is((select concat_ws('|',actor_id::text,subject,person_id::text,action,details->>'person_name',details->'changed'->>0) from public.company_log where source='member_audit' order by id desc limit 1),
 '20000000-0000-0000-0000-000000000001|member|20000000-0000-0000-0000-000000000003|member_changed|مراجع|grant_money_figures','a Member change writes a log row naming the Member and the setting');
update public.members set role='manager' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select is((select concat_ws('|',details->>'old_role',details->>'new_role') from public.company_log where source='member_audit' order by id desc limit 1),'contributor|manager','a Role change keeps the Role before and after');

-- An Agent change writes a row with the Agent and its name.
reset role;
insert into public.hermes_agents(company_id,name,speciality,profile) values ('10000000-0000-0000-0000-000000000001','Scribe','Writing','scribe'),
 ('10000000-0000-0000-0000-000000000002','Elsewhere','Writing','elsewhere');
select set_config('test.scribe',(select id::text from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and name='Scribe'),true);
set local role authenticated;
select lives_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001',(select id from public.hermes_agents where name='Scribe'))$$,'the Owner removes another Agent');
select is((select concat_ws('|',actor_id::text,subject,action,details->>'agent_name') from public.company_log where source='hermes_agent_audit' and company_id='10000000-0000-0000-0000-000000000001' order by id desc limit 1),
 '20000000-0000-0000-0000-000000000001|agent|agent_removed|Scribe','an Agent change writes a log row naming the Agent');
select ok((select agent_id from public.company_log where source='hermes_agent_audit' and company_id='10000000-0000-0000-0000-000000000001' order by id desc limit 1)=current_setting('test.scribe')::uuid,'the row points at the Agent');
select set_config('test.elsewhere',(select id::text from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000002' and name='Elsewhere'),true);
select lives_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000002',(select id from public.hermes_agents where name='Elsewhere'))$$,'a change in another Company');
select is((select concat_ws('|',action,details->>'agent_name') from public.company_log where company_id='10000000-0000-0000-0000-000000000002' and action='agent_removed' order by id desc limit 1),
 'agent_removed|Elsewhere','the Owner of both reads it, naming the Agent');
select ok((select agent_id from public.company_log where company_id='10000000-0000-0000-0000-000000000002' and action='agent_removed' order by id desc limit 1)=current_setting('test.elsewhere')::uuid,'and its row points at that Agent');

-- Scope: a Member reads only their own Companies' rows.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000002'),0,'a Viewer of RS Learning reads nothing of R&S Consultations');
select ok((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001')>=6,'a Viewer reads the log of their own Company');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select is((select string_agg(distinct company_id::text,',' order by company_id::text) from public.company_log),'10000000-0000-0000-0000-000000000001,10000000-0000-0000-0000-000000000003','a Member of two Companies reads the rows of both, RS Learning and Aleem');
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000002'),0,'and none of a Company they are not in');

-- Nothing in the log is ever deleted or rewritten, not even by the Owner.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$delete from public.company_log where company_id='10000000-0000-0000-0000-000000000001'$$,'42501',null,'the Owner cannot delete a log row');
select throws_ok($$update public.company_log set body='rewritten' where source='work_activity'$$,'42501',null,'the Owner cannot rewrite a log row');
select throws_ok($$insert into public.company_log(company_id,actor_kind,subject,action,source,source_id,created_at) values('10000000-0000-0000-0000-000000000001','system','member','forged','member_audit',999999,now())$$,'42501',null,'no Member writes a log row by hand');
reset role;
select throws_ok($$delete from public.company_log$$,'42501','logIsPermanent','even the database owner cannot delete a row');
select throws_ok($$update public.company_log set action='changed'$$,'42501','logIsPermanent','nor rewrite one');
select * from finish();
rollback;
