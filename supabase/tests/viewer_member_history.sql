begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #3995: a direct read as each Role shows that a Viewer reads neither the Members change log nor its rows in the
-- Activity log, while a Contributor, a Manager and an Administrator keep reading both.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

-- The Owner changes a Contributor's Role and removes them, writing one line of each kind.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$update public.members set role='viewer' where company_id='10000000-0000-0000-0000-000000000001' and person_id='30000000-0000-0000-0000-000000000005'$$,'the Owner changes a Member''s Role');
select lives_ok($$select public.remove_member('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000005')$$,'the Owner removes the Member');

reset role;
select set_config('test.audit',(select count(*)::text from public.member_audit where company_id='10000000-0000-0000-0000-000000000001'),true);
select set_config('test.log',(select count(*)::text from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and source='member_audit'),true);
set local role authenticated;

-- The Viewer reads neither the Role change nor the removal, in either place, and still reads the rest of the log.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.member_audit where company_id='10000000-0000-0000-0000-000000000001'),0,'a Viewer reads no Members change log');
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and source='member_audit'),0,'a Viewer reads no Member change history in the Activity log');
select ok((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001')>0,'a Viewer still reads the rest of the Activity log');
select is(public.can_read_member_history('10000000-0000-0000-0000-000000000001'),false,'the read check refuses a Viewer');

-- A Contributor reads every line, as before.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.member_audit where company_id='10000000-0000-0000-0000-000000000001'),current_setting('test.audit')::int,'a Contributor reads the Members change log');
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and source='member_audit'),current_setting('test.log')::int,'a Contributor reads its Activity log rows');
select is(public.can_read_member_history('10000000-0000-0000-0000-000000000001'),true,'the read check allows a Contributor');

-- A Manager reads every line, as before.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.member_audit where company_id='10000000-0000-0000-0000-000000000001'),current_setting('test.audit')::int,'a Manager reads the Members change log');
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and source='member_audit'),current_setting('test.log')::int,'a Manager reads its Activity log rows');

-- An Administrator reads every line, as before.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.member_audit where company_id='10000000-0000-0000-0000-000000000001'),current_setting('test.audit')::int,'an Administrator reads the Members change log');
select is((select count(*)::int from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and source='member_audit'),current_setting('test.log')::int,'an Administrator reads its Activity log rows');
select * from finish();
rollback;
