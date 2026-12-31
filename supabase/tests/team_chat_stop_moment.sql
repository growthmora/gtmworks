begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
-- #5828: a Stop whose connection dropped as it was sent has its name kept late, at the moment it was sent, so the name lands on
-- the Turn it stopped and never on one stopped meanwhile. PQ Learning: 1 Owner, 2 Manager.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5828000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f5828000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001');
create function pg_temp.stop(person int, generation bigint, ago interval) returns void language sql as $$
 select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a5828000-0000-0000-0000-000000000001',('20000000-0000-0000-0000-00000000000'||person)::uuid,generation,'chat-a',ago)$$;
create function pg_temp.kept(generation bigint) returns text language sql as $$
 select right(person_id::text,1)||' '||extract(epoch from now()-created_at)::int from public.team_chat_stops where agent_id='a5828000-0000-0000-0000-000000000001' and session_id='chat-a' and execution_generation=generation$$;
grant execute on function pg_temp.stop(int,bigint,interval), pg_temp.kept(bigint) to service_role;

set local role service_role;
select lives_ok($$select pg_temp.stop(1,3,interval '60 seconds')$$,'a stop is written 60 seconds after it was sent');
select is(pg_temp.kept(3),'1 60','and kept with the moment it was sent');
select pg_temp.stop(1,4,null);
select is(pg_temp.kept(4),'1 0','a stop with no moment is kept with the write''s own');
select throws_ok($$select pg_temp.stop(1,5,interval '-1 minute')$$,'22023','teamChatStopInvalid','a moment in the future is refused');
select throws_ok($$select pg_temp.stop(1,5,interval '6 minutes')$$,'22023','teamChatStopInvalid','and one older than the limit');
-- The rule for a generation already kept goes by the stops' own moments, not by when they are written.
select pg_temp.stop(2,6,interval '70 seconds');
select pg_temp.stop(1,6,interval '72 seconds');
select is(pg_temp.kept(6),'2 70','the name kept for a Turn stays when another Member''s stop of it is written late');
select pg_temp.stop(2,7,interval '4 minutes');
select pg_temp.stop(1,7,interval '1 minute');
select is(pg_temp.kept(7),'1 60','a number held minutes before by another Turn is written over');
select throws_ok($$select pg_temp.stop(4,8,null)$$,'42501','teamChatNotAllowed','a Viewer''s stop is refused');
-- The previous release's writer still answers by its own arguments.
select lives_ok($$select public.write_team_chat_stop(c=>'10000000-0000-0000-0000-000000000001',agent=>'a5828000-0000-0000-0000-000000000001',person=>'20000000-0000-0000-0000-000000000002',generation=>9,session=>'chat-a')$$,'the previous release''s call is not ambiguous');
reset role;
set local role authenticated;
select throws_ok($$select public.write_team_chat_stop('10000000-0000-0000-0000-000000000001','a5828000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',9,'chat-a',interval '0')$$,'42501',null,'no signed-in caller writes one');
reset role;
select * from finish();
rollback;
