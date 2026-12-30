import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #3402 replays the migration that names the Agent of an App's or a Skill-hub line in the log row's agent_id, on an
// install that holds such lines written before it with the Agent only in details.agent_name. PQ Learning has Lead (main),
// Ads and SEO; the Contributor (…03) is allowed Ads, the Viewer (…04) nothing beside Lead. Before the update the
// Contributor reads the old line about SEO; after it, the old and the new lines about SEO reach the Administrator only,
// the lines about Ads reach the Contributor too, and a Company-wide line reaches every Member as before.
const migration = readFileSync('supabase/migrations/20270712034020_app_lines_name_their_agent.sql', 'utf8');
const c = '10000000-0000-0000-0000-000000000001';
const sql = `begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a3402000-0000-0000-0000-000000000001','${c}','f3402000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a3402000-0000-0000-0000-000000000002','${c}','f3402000-0000-0000-0000-000000000002','Ads',false,'default'),
 ('a3402000-0000-0000-0000-000000000003','${c}','f3402000-0000-0000-0000-000000000003','SEO',false,'default');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('${c}','20000000-0000-0000-0000-000000000003','a3402000-0000-0000-0000-000000000002');

-- As the previous release wrote them: the audit row names the Agent, its log row only in details.
alter table public.company_audit disable trigger company_audit_company_log;
insert into public.company_audit(id,company_id,actor_id,action,app,agent_id) overriding system value values
 (934020001,'${c}','20000000-0000-0000-0000-000000000001','app_connected','client-kb','a3402000-0000-0000-0000-000000000002'),
 (934020002,'${c}','20000000-0000-0000-0000-000000000001','app_connected','client-kb2','a3402000-0000-0000-0000-000000000003');
insert into public.company_audit(id,company_id,actor_id,action,agent_id,skill) overriding system value values
 (934020003,'${c}','20000000-0000-0000-0000-000000000001','skill_hub_installed','a3402000-0000-0000-0000-000000000003','seo-audit');
alter table public.company_audit enable trigger company_audit_company_log;
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
 select a.company_id,a.actor_id,'person','Omar','company',a.action,
  case when a.app is not null then jsonb_build_object('app',a.app) else jsonb_build_object('skill',a.skill,'for','agent') end
   ||jsonb_build_object('agent_name',(select g.name from public.hermes_agents g where g.id=a.agent_id)),
  'company_audit',a.id,a.created_at
 from public.company_audit a where a.id between 934020001 and 934020003;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select string_agg(details->>'agent_name',',' order by source_id) from public.company_log where source='company_audit' and source_id between 934020001 and 934020003),
 'Ads,SEO,SEO','before the update, the Contributor reads the old lines naming SEO, an Agent hidden from them');
reset role;

select lives_ok($q$${migration}$q$,'the update applies on that install');
select is((select string_agg(agent_id::text,',' order by source_id) from public.company_log where source='company_audit' and source_id between 934020001 and 934020003),
 'a3402000-0000-0000-0000-000000000002,a3402000-0000-0000-0000-000000000003,a3402000-0000-0000-0000-000000000003',
 'each old line takes the Agent of the audit row it was made from');

-- After the update: an App turned off for each Agent, and a Skill-hub install for the whole Company.
insert into public.company_audit(company_id,actor_id,action,app,agent_id) values
 ('${c}','20000000-0000-0000-0000-000000000001','app_disconnected','client-kb','a3402000-0000-0000-0000-000000000002'),
 ('${c}','20000000-0000-0000-0000-000000000001','app_disconnected','client-kb2','a3402000-0000-0000-0000-000000000003');
insert into public.company_audit(company_id,actor_id,action,skill) values ('${c}','20000000-0000-0000-0000-000000000001','skill_hub_installed','company-wide');
select is((select string_agg(l.action||':'||coalesce(l.agent_id::text,'-'),',' order by l.id) from public.company_log l
  join public.company_audit a on l.source='company_audit' and l.source_id=a.id where a.company_id='${c}' and (a.action='app_disconnected' and a.app like 'client-kb%' or a.skill='company-wide')),
 'app_disconnected:a3402000-0000-0000-0000-000000000002,app_disconnected:a3402000-0000-0000-0000-000000000003,skill_hub_installed:-',
 'a new line about one Agent names it in agent_id, and a Company-wide line names none');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select string_agg(action||':'||(details->>'agent_name'),',' order by id) from public.company_log where action like 'app\\_%' and details->>'app' like 'client-kb%'),
 'app_connected:Ads,app_disconnected:Ads','the Contributor reads the old and the new App lines about Ads, and none about SEO');
select is((select count(*)::int from public.company_log where details->>'agent_name'='SEO'),0,'no line names SEO to them');
select is((select count(*)::int from public.company_log where action='skill_hub_installed' and details->>'skill'='company-wide'),1,'a Company-wide line reads as before');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.company_log where details->>'agent_name' in ('Ads','SEO')),0,'the Viewer, allowed neither, reads no line naming either');
select is((select count(*)::int from public.company_log where action='skill_hub_installed' and details->>'skill'='company-wide'),1,'and the Company-wide line');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select string_agg(action||':'||(details->>'agent_name'),',' order by id) from public.company_log where (action like 'app\\_%' and details->>'app' like 'client-kb%') or details->>'skill'='seo-audit'),
 'app_connected:Ads,app_connected:SEO,skill_hub_installed:SEO,app_disconnected:Ads,app_disconnected:SEO','the Administrator reads every line about both');
select * from finish();
rollback;
`;
testDb(import.meta.url, sql);
