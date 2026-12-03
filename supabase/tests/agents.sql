begin;
create extension if not exists pgtap with schema extensions;
select plan(2);
-- The old board's part of this test left with its tables (#1296).
-- An idempotency result a person's Agent stored stays as it was written.
insert into public.agent_requests(company_id,person_id,request_key,fingerprint,result) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','retry-key','same','{"id":1}');
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
with changed as (update public.agent_requests set result='{}' where request_key='retry-key' returning 1) select is(count(*)::int,0,'agent cannot rewrite idempotency result') from changed;
with removed as (delete from public.agent_requests where request_key='retry-key' returning 1) select is(count(*)::int,0,'agent cannot delete idempotency result') from removed;
reset role;
select * from finish();
rollback;
