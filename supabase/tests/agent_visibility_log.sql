begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
-- #1354: showing an Agent to a Member, or hiding it, writes one line in the Members change log (member_audit) and one in
-- the Activity log (company_log): who changed it, for whom, which Agent, when. RS Learning has Lead (main), Ads and SEO;
-- the Manager (…02) sees Ads only, the Contributor (…03) is the one changed.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1354000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1354000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001'),
 ('a1354000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f1354000-0000-0000-0000-000000000002','Ads','Ads',false,'default'),
 ('a1354000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','f1354000-0000-0000-0000-000000000003','SEO','SEO',false,'default');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1354000-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

-- The Owner switches Ads and SEO on for the Contributor, SEO off again, and switches Ads on a second time.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000002',true);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000003',true);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000003',false);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000002',true);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000003',false);

select is((select string_agg(action||':'||actor_name||':'||person_name||':'||(coalesce(after_data,before_data)->>'agent_name'),',' order by id)
  from public.member_audit where person_id='20000000-0000-0000-0000-000000000003' and action like '%_AGENT'),
 'SHOW_AGENT:عمر:مراجع:Ads,SHOW_AGENT:عمر:مراجع:SEO,HIDE_AGENT:عمر:مراجع:SEO',
 'each switch that changed something is one line of the Members change log: who, for whom, which Agent');
select is((select count(*)::int from public.member_audit where action like '%_AGENT' and agent_id is null),0,'each names the Agent by its id');
select is((select string_agg(l.action||':'||l.actor_name||':'||(l.details->>'person_name')||':'||(l.details->>'agent_name'),',' order by l.id)
  from public.company_log l where l.subject='member' and l.person_id='20000000-0000-0000-0000-000000000003' and l.action in ('agent_shown','agent_hidden')),
 'agent_shown:عمر:مراجع:Ads,agent_shown:عمر:مراجع:SEO,agent_hidden:عمر:مراجع:SEO',
 'and one line of the Activity log');
select is((select count(*)::int from public.company_log l where l.action in ('agent_shown','agent_hidden') and l.agent_id is null),0,'which names the Agent too');
select is((select count(*)::int from public.company_log l join public.member_audit a on a.id=l.source_id
  where l.source='member_audit' and l.action in ('agent_shown','agent_hidden') and l.created_at=a.created_at and l.actor_kind='person'),3,
 'at the time of the change, written by a person');

-- A Manager's switch is written under the Manager's name.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a1354000-0000-0000-0000-000000000002',true);
select is((select actor_name||':'||person_name from public.member_audit where action='SHOW_AGENT' and person_id='20000000-0000-0000-0000-000000000004'),'مدير:مشاهد','a Manager''s switch names the Manager');
-- The Manager does not see SEO: neither line about it reaches them, while the lines about Ads do.
select is((select string_agg(coalesce(after_data,before_data)->>'agent_name',',' order by id) from public.member_audit where action like '%_AGENT'),'Ads,Ads',
 'a Manager reads the Members change log''s lines about the Agents they see only');
select is((select string_agg(details->>'agent_name',',' order by id) from public.company_log where action in ('agent_shown','agent_hidden')),'Ads,Ads',
 'and the Activity log''s');

-- The Contributor, who now sees Ads and not SEO, reads the line that opened Ads for them and nothing of SEO.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select string_agg(action||':'||(details->>'agent_name'),',' order by id) from public.company_log where action in ('agent_shown','agent_hidden')),'agent_shown:Ads,agent_shown:Ads',
 'a Member reads no line naming an Agent hidden from them');
select is((select count(*)::int from public.member_audit where coalesce(after_data,before_data)->>'agent_name'='SEO'),0,'not in the Members change log either');

-- Refused switches write nothing.
select throws_ok($$select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1354000-0000-0000-0000-000000000003',true)$$,'42501','agentVisibilityNotAllowed','a Contributor cannot switch');
reset role;
select is((select count(*)::int from public.member_audit where action like '%_AGENT'),4,'a refused switch writes no line');
select is((select count(*)::int from public.company_log where action in ('agent_shown','agent_hidden')),4,'nor in the Activity log');

-- A switch's line keeps the Member's Role then: a Member made Administrator later is not an Administrator for what came
-- before (was_company_owner_at reads the latest line before an act, Codex review of #1434).
reset role;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
update public.member_audit set created_at=now()+interval '1 hour' where person_id='20000000-0000-0000-0000-000000000003' and action='UPDATE' and after_data->>'role'='owner';
select is(public.was_company_owner_at('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',extract(epoch from now())),false,
 'a Contributor shown an Agent and made Administrator later was no Administrator before');

-- A line written before this change, with no Agent on it, still reads for every Member.
insert into public.member_audit(company_id,actor_id,actor_name,person_id,person_name,action)
 values('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','عمر','20000000-0000-0000-0000-000000000003','مراجع','UPDATE');
set local role authenticated;
select is((select count(*)::int from public.member_audit where action='UPDATE' and before_data is null and after_data is null and agent_id is null),1,'a line with no Agent reads as before');
select * from finish();
rollback;
