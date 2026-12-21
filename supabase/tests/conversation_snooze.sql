begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
-- #3909: a person's own snooze of a Conversation until a time lives on their own row: setting sets until and when it was
-- set, a later Turn's activity is compared to when; only their own rows change; unsnoozing clears both; a non-member and
-- anon change nothing; the Company's page reads carry both columns.

do $$ begin
 if not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default) then
  insert into public.hermes_agents(id,company_id,name,is_default,profile)
   values('a3909000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001');
 end if;
end $$;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select 'c3909000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',id,'Lead','s-snooze-owner'
  from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default order by id limit 1;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select 'c3909000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',id,'Lead','s-snooze-other'
  from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default order by id limit 1;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000001','c3909000-0000-4000-8000-000000000002']::uuid[],now()+interval '1 hour')$$,
 'a Member snoozes their Conversations with the signed-in Member''s own function');
reset role;
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000001' and snoozed_until is not null and snoozed_at is not null),1,'the owner''s row keeps the until time and when it was set');
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000002' and snoozed_until is null and snoozed_at is null),1,'another person''s Conversation is left alone');
set local role authenticated;
select is((select (e->>'snoozed_until')::timestamptz from jsonb_array_elements(public.company_page_reads('rs-learning')->'conversations') e where e->>'id'='c3909000-0000-4000-8000-000000000001'),
 (select snoozed_until from public.conversations where id='c3909000-0000-4000-8000-000000000001'),
 'the Company''s page reads carry the snooze time');
select is((select e->'snoozed_at' is not null and e->'snoozed_at' <> 'null'::jsonb from jsonb_array_elements(public.company_page_reads('rs-learning')->'conversations') e where e->>'id'='c3909000-0000-4000-8000-000000000001'),true,'and when it was set');
select is((select count(*)::int from public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000001']::uuid[],null)),1,'its owner unsnoozes it');
reset role;
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000001' and snoozed_until is null and snoozed_at is null),1,'unsnoozing clears both columns');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000001']::uuid[],now()+interval '1 hour')),0,'another Member cannot snooze someone else''s Conversation');
select is((select count(*)::int from public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000002']::uuid[],now()+interval '1 hour')),1,'the owner can snooze their own');
reset role;
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000001' and snoozed_until is null),1,'the other Member''s attempt changed nothing');
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000002' and snoozed_until is not null),1,'the owner''s own snooze stands');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000002']::uuid[],now()+interval '1 hour')),0,'an Administrator cannot snooze another person''s Conversation');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000099',true);
select is((select count(*)::int from public.snooze_conversations('10000000-0000-0000-0000-000000000001',
 array['c3909000-0000-4000-8000-000000000001']::uuid[],now()+interval '1 hour')),0,'someone outside the Company snoozes nothing');
reset role;
set local role anon;
select throws_ok($$select public.snooze_conversations('10000000-0000-0000-0000-000000000001',array[]::uuid[],now())$$,'42501',null,'anon cannot call it');
reset role;
select is((select count(*)::int from public.conversations where id='c3909000-0000-4000-8000-000000000002' and snoozed_until is not null),1,'the owner''s snooze is unchanged by the refused calls');
select * from finish();
rollback;
