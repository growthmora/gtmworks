begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #3028 (was #2925): a first send refused before the Engine took it leaves no empty Conversation. The send's check says
-- it wrote the row (`made`), and only the server lets that row go, for the person who sent it, while no later send
-- touched it; a Conversation that had its row says not made and keeps it.
insert into public.companies(id,slug,name) values ('10000000-0000-0000-0000-000000003028','unsent-send','Unsent Co');
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000003028','20000000-0000-0000-0000-000000000001','owner'),
 ('10000000-0000-0000-0000-000000003028','20000000-0000-0000-0000-000000000002','manager');
insert into public.hermes_agents(id,company_id,connection_id,name,profile,is_default) values
 ('f3028000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000003028',gen_random_uuid(),'Lead','co-10000000000000000000000000003028',true);

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000001','f3028000-0000-0000-0000-000000000001','Plan this week')->>'made')::boolean,true,
 'a first send''s check says it wrote the row');
select is((public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000002','f3028000-0000-0000-0000-000000000001','Plan next week')->>'made')::boolean,true,
 'and so does another first send');
select throws_ok($$select public.drop_unsent_conversation('c3028000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')$$,'42501',null,
 'a signed-in person cannot let a row go themselves');
reset role;

-- The second Conversation's message went, and a later send found its row: it is not made, and moved last_message_at.
update public.conversations set created_at=created_at-interval '1 minute',last_message_at=last_message_at-interval '1 minute' where id='c3028000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000002',null,'And the week after')->>'made')::boolean,false,
 'a send in a Conversation that had its row says it did not write it');
reset role;

set local role service_role;
select is(public.drop_unsent_conversation('c3028000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'),false,
 'another person''s refused send lets nobody''s row go');
select is(public.drop_unsent_conversation('c3028000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001'),false,
 'a row a later send touched stays');
select is(public.drop_unsent_conversation('c3028000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001'),true,
 'the refused first send''s own row goes');
reset role;
select is((select count(*)::int from public.conversations where id='c3028000-0000-0000-0000-000000000001'),0,'so the sidebar lists no empty Conversation');
select is((select count(*)::int from public.conversations where id='c3028000-0000-0000-0000-000000000002'),1,'and the one whose message went is kept');

-- The same words sent again with the same id (the box, or the gallery's Add it again) write the row again.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000001','f3028000-0000-0000-0000-000000000001','Plan this week')->>'made')::boolean,true,
 'the same id sent again writes its row again');
reset role;
select is((select agent_name from public.conversations where id='c3028000-0000-0000-0000-000000000001'),'Lead','with its Agent');

-- A later send whose transaction began no later than the first send's (now() is a transaction's start, here the same
-- for both) still moves the row past its created_at once it holds the lock, so the first send's refusal cannot let go
-- a row the later send took.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000003','f3028000-0000-0000-0000-000000000001','Plan the launch')->>'made')::boolean,true,
 'a first send writes its row');
select public.start_engine_conversation('10000000-0000-0000-0000-000000003028','c3028000-0000-0000-0000-000000000003',null,'And the post after it');
reset role;
set local role service_role;
select is(public.drop_unsent_conversation('c3028000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000001'),false,
 'a row a later send took at the same clock stays');
reset role;

select * from finish();
rollback;
