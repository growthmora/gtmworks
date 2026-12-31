begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- Who reads a private row of the Activity log (ADR 0072): the words of a private Conversation that a row carries reach
-- the person it names (its teller), the person who acted and Administrators; a row private to Managers reaches Managers
-- too. Seed people of PQ Learning: 0001 Administrator, 0002 Manager, 0003 Contributor (the teller), 0005 Contributor
-- (the one who acted), 0004 Viewer and 3000…0001 Contributor (neither).
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
 select '10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','person','Somebody','company','probe',details,source,id,now()
 from (values (1,'conversation_deletes','{"private":true,"teller":"20000000-0000-0000-0000-000000000003","title":"mine"}'::jsonb),
  (2,'agent_handovers','{"private":"owners","teller":"20000000-0000-0000-0000-000000000003"}'),
  (3,'company_links','{"private":"managers"}')) as row(id,source,details);
create temp view reads with (security_invoker=true) as select coalesce(string_agg(source_id::text,',' order by source_id),'') as rows from public.company_log where action='probe';
grant select on reads to authenticated;
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select rows from reads),'1,2,3','an Administrator reads all three');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select rows from reads),'3','a Manager reads only the row private to Managers');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select rows from reads),'1,2','the person a row names reads it, though another acted');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select is((select rows from reads),'1,2,3','the person who acted reads their own, though it names another');
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
select is((select rows from reads),'','another Contributor reads none');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select rows from reads),'','a Viewer reads none');
select * from finish();
rollback;
