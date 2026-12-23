begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
-- #4482: who wrote a message stays with it when the Engine puts it on another row: by the message's uid once it is known,
-- and by the server moving the record when a rate limit's retry sends the message again.
insert into public.companies(id,slug,name) values ('10000000-0000-0000-0000-000000004482','writer-rows','Writer Co');
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000004482','20000000-0000-0000-0000-000000000001','owner'),
 ('10000000-0000-0000-0000-000000004482','20000000-0000-0000-0000-000000000003','contributor');
insert into public.hermes_agents(id,company_id,connection_id,name,profile,is_default) values
 ('f4482000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000004482',gen_random_uuid(),'Lead','co-10000000000000000000000000004482',true);
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c4482000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000004482','20000000-0000-0000-0000-000000000003','f4482000-0000-0000-0000-000000000001','Lead','s-one-4482'),
 ('c4482000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000004482','20000000-0000-0000-0000-000000000003','f4482000-0000-0000-0000-000000000001','Lead','s-two-4482');
create function pg_temp.said(chat int, key int, message_row bigint default null, message_uid text default null) returns boolean language sql as $$
 select public.record_conversation_writer('10000000-0000-0000-0000-000000004482',('c4482000-0000-0000-0000-00000000000'||chat)::uuid,('d4482000-0000-0000-0000-00000000000'||key)::uuid,'20000000-0000-0000-0000-000000000001',message_row,message_uid) $$;
create function pg_temp.moved(chat int, from_row bigint, from_uid text, to_row bigint, to_uid text default null) returns boolean language sql as $$
 select public.move_conversation_writer(('c4482000-0000-0000-0000-00000000000'||chat)::uuid,from_row,from_uid,to_row,to_uid) $$;
create function pg_temp.at(chat int, key int) returns text language sql as $$
 select coalesce(message_row::text,'-')||' '||coalesce(message_uid,'-') from public.conversation_writers
  where conversation_id=('c4482000-0000-0000-0000-00000000000'||chat)::uuid and send_key=('d4482000-0000-0000-0000-00000000000'||key)::uuid $$;
grant execute on function pg_temp.said(int,int,bigint,text), pg_temp.moved(int,bigint,text,bigint,text), pg_temp.at(int,int) to service_role, authenticated;

set local role service_role;
-- A send's record: its row, then the uid of the message on it, in whichever order they come.
select pg_temp.said(1,1,11);
select pg_temp.said(1,1,11,'u11');
select is(pg_temp.at(1,1),'11 u11','a record is told its message''s uid after its row');
select pg_temp.said(1,1,11);
select is(pg_temp.at(1,1),'11 u11','the row told again keeps the uid');
select pg_temp.said(1,2,12,'u12');
select is(pg_temp.at(1,2),'12 u12','a uid told first makes the record');
select pg_temp.said(1,3);
select pg_temp.said(1,3,13,'u13');
select is(pg_temp.at(1,3),'13 u13','a record with no row yet takes both');
select pg_temp.said(2,1,11,'u11');

-- A retry's new row.
select is(pg_temp.moved(1,11,null,21),true,'a retried message''s record moves by its row');
select is(pg_temp.at(1,1),'21 -','to the new row, whose uid is another');
select is(pg_temp.at(1,2)||', '||pg_temp.at(1,3),'12 u12, 13 u13','no other message of the Conversation is moved');
select is(pg_temp.at(2,1),'11 u11','nor the same row''s in another Conversation');
select pg_temp.said(1,1,11,'u11');
select is(pg_temp.at(1,1),'21 -','the cut row''s uid told late does not take the record back');
select pg_temp.moved(1,11,'u11',21,'u21');
select is(pg_temp.at(1,1),'21 u21','the new row''s uid is told to the record already moved');
select pg_temp.moved(1,99,'u12',22,'u22');
select pg_temp.moved(1,99,'u12',22);
select is(pg_temp.at(1,2),'22 u22','a message the Engine had moved is found by its uid, and the row told after the uid keeps it');
select is(pg_temp.moved(1,13,'another',23),false,'a row that holds another message by now moves nothing');

-- The writer asked about at the limit's reset is found by the uid, then by the row.
reset role;
update public.members set role='viewer' where company_id='10000000-0000-0000-0000-000000004482' and person_id='20000000-0000-0000-0000-000000000003';
select is(public.conversation_writer_may_send('c4482000-0000-0000-0000-000000000001',98,'u13'),true,'the Administrator who wrote a message moved to another row may still send');
select is(public.conversation_writer_may_send('c4482000-0000-0000-0000-000000000001',98),false,'by the row alone it is its owner''s, who may not');
select is(public.conversation_writer_may_send('c4482000-0000-0000-0000-000000000001',13),true,'and with no uid named the row still finds its writer');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select pg_temp.moved(1,13,null,24)$$,'42501',null,'a signed-in person moves no record');
reset role;
select throws_ok($$select pg_temp.moved(1,13,null,null)$$,'22023','conversationFailed','a move names both rows');
select * from finish();
rollback;
