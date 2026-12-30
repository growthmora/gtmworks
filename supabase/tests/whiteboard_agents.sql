begin;
create extension if not exists pgtap with schema extensions;
select plan(60);
-- #5051, #5052, #5053 (ADR 0092): an Agent does on a whiteboard what the person whose message it answers may do, and in
-- a Run nobody's message started only what is shared with the Company; a change happens once for its key and is taken
-- back by its turn; an arrow goes with its ends; a copy leaves a node's join behind; a deleted board's images go.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5051000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','e5051000-0000-4000-8000-000000000001','Nora',false,'nora-boards'),
 ('a5051000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000003','e5051000-0000-4000-8000-000000000003','Rami',false,'rami-boards');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c5051000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5051000-0000-4000-8000-000000000001','Nora','session-of-3');
create function pg_temp.act_as(n int) returns void language sql as $$
 select set_config('request.jwt.claims','{"aal":"aal1"}',true),set_config('request.jwt.claim.sub','20000000-0000-0000-0000-00000000000'||n,true) $$;
-- Nora, for person n; for nobody when n is null.
create function pg_temp.nora(n int, call text, args jsonb default '{}') returns jsonb language sql as $$
 select public.whiteboard_for_agent(jsonb_build_object('company','10000000-0000-0000-0000-000000000001','profile','nora-boards','person','20000000-0000-0000-0000-00000000000'||n),call,args) $$;
create function pg_temp.b() returns uuid language sql as $$ select current_setting('test.b')::uuid $$;
create function pg_temp.n(k int) returns uuid language sql as $$ select ('b0510000-0000-4000-8000-00000000000'||k)::uuid $$;
create function pg_temp.root() returns uuid language sql as $$ select root_id from public.whiteboards where id=pg_temp.b() $$;
create function pg_temp.put(k int, kind text default 'topic', data jsonb default '{"title":"Words"}') returns jsonb language sql as $$
 select jsonb_build_object('op','put','id',pg_temp.n(k),'kind',kind,'parent',case when kind='topic' then pg_temp.root() end,'rank',k,'x',case when kind<>'topic' then 0 end,'y',case when kind<>'topic' then 0 end,'data',data) $$;
create function pg_temp.change(n int, key text, turn text, variadic acts jsonb[]) returns jsonb language sql as $$
 select pg_temp.nora(n,'whiteboard_apply',jsonb_build_object('b',pg_temp.b(),'key',key,'turn',turn,'acts',to_jsonb(acts))) $$;

grant execute on function pg_temp.act_as(int),pg_temp.b(),pg_temp.root(),pg_temp.n(int) to authenticated;

select ok(not has_function_privilege('authenticated','public.whiteboard_for_agent(jsonb,text,jsonb)','execute') and not has_function_privilege('anon','public.whiteboard_for_agent(jsonb,text,jsonb)','execute'),
 'no signed-in person asks as an Agent');
select ok(not has_table_privilege('authenticated','public.whiteboard_agent_changes','select'),'and none reads the changes kept for an undo');

-- Made for a person: theirs, private until they share it.
select set_config('test.b',pg_temp.nora(3,'whiteboard_make','{"key":"make-0001","turn":"t1"}')#>>'{}',true);
select is((select jsonb_build_array(made_by,shared,agent_id) from public.whiteboards where id=pg_temp.b()),
 '["20000000-0000-0000-0000-000000000003",false,"a5051000-0000-4000-8000-000000000001"]'::jsonb,'a board made for a person is that person''s, private');
select is(pg_temp.nora(3,'whiteboard_make','{"key":"make-0001","turn":"t1"}')#>>'{}',pg_temp.b()::text,'made once for its key');
select is(jsonb_array_length(pg_temp.change(3,'change-01','t1',pg_temp.put(1),pg_temp.put(2))->'items'),3,'and changed');
select is(jsonb_array_length(pg_temp.nora(5,'whiteboard_list')),0,'for another person the Agent does not see it');
select throws_ok($$select pg_temp.nora(5,'whiteboard_changes',jsonb_build_object('b',pg_temp.b()))$$,'P0002','whiteboardNotFound','reads none of it');
select throws_ok($$select pg_temp.change(1,'change-02','t2',pg_temp.put(3))$$,'P0002','whiteboardNotFound','and changes nothing, for an Administrator too');
select throws_ok($$select pg_temp.change(null,'change-02','t2',pg_temp.put(3))$$,'P0002','whiteboardNotFound','nor when nobody''s message started its Run');
select is(jsonb_array_length(public.whiteboard_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-boards","sessions":["a-later-part","session-of-3"]}','whiteboard_list','{}')),1,
 'in a private Conversation it is the person whose Conversation it is');
select throws_ok($$select public.whiteboard_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-boards","sessions":["nobody-knows"]}','whiteboard_list','{}')$$,'42501','whiteboardNobody','a chat whose person is not known is nobody''s');
-- Whoever wrote the message being answered, not whose Conversation it is (#3903): an Administrator writing there reads their own boards.
create function pg_temp.chat(more jsonb, call text, args jsonb default '{}') returns jsonb language sql as $$
 select public.whiteboard_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-boards","sessions":["session-of-3"]}'::jsonb||more,call,args) $$;
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row,message_uid) values
 ('10000000-0000-0000-0000-000000000001','c5051000-0000-4000-8000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000001',70,'uid-of-1'),
 ('10000000-0000-0000-0000-000000000001','c5051000-0000-4000-8000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000003',71,'uid-of-3');
select is(pg_temp.chat('{"asked":true,"row":70,"uid":"uid-of-1"}','whiteboard_who')->>'person','20000000-0000-0000-0000-000000000001','the writer of the message answered, by its uid');
select is(pg_temp.chat('{"asked":true,"row":70}','whiteboard_who')->>'person','20000000-0000-0000-0000-000000000001','or by its row');
select is(jsonb_array_length(pg_temp.chat('{"asked":true,"uid":"uid-of-1"}','whiteboard_list')),0,'who does not see the private board of the person whose Conversation it is');
select is(pg_temp.chat('{"asked":true,"row":72,"uid":"uid-of-old"}','whiteboard_who')->>'person','20000000-0000-0000-0000-000000000003','a message with no record is the Conversation''s person''s');
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id) values ('10000000-0000-0000-0000-000000000001','c5051000-0000-4000-8000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000001');
select throws_ok($$select pg_temp.chat('{"asked":true,"row":72,"uid":"uid-of-old"}','whiteboard_who')$$,'42501','whiteboardNobody','but nobody''s while another person''s message there is not known by its row yet');
select is(jsonb_array_length(pg_temp.chat('{"asked":false}','whiteboard_list')),0,'a Turn there that no message started sees shared boards alone');
select throws_ok($$select pg_temp.chat('{"asked":false}','whiteboard_make','{"key":"make-9999","turn":"t"}')$$,'42501','whiteboardNotAsked','and makes none, for it would be everybody''s to read');
select is(pg_temp.nora(3,'whiteboard_spent','{"key":"make-0001"}')#>>'{}',pg_temp.b()::text,'a key says which board it was spent on');
select is(pg_temp.nora(3,'whiteboard_changes',jsonb_build_object('b',pg_temp.b()))->'board'->'agents','null'::jsonb,'a board names no Agent its reader does not see');
select pg_temp.act_as(1); select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5051000-0000-4000-8000-000000000001',true); select set_config('request.jwt.claim.sub','',true);
select is(pg_temp.nora(3,'whiteboard_changes',jsonb_build_object('b',pg_temp.b()))->'board'->'agents','{"a5051000-0000-4000-8000-000000000001":"Nora"}'::jsonb,'and the others that drew on it by name');
select throws_ok($$select public.whiteboard_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"rami-boards"}','whiteboard_list','{}')$$,'42501','whiteboardNotAnAgent','an Agent of another Company is none here');
select throws_ok($$select pg_temp.nora(3,'whiteboard_share',jsonb_build_object('b',pg_temp.b()))$$,'22023','whiteboardInvalid','it shares no board');
select throws_ok($$select pg_temp.nora(3,'whiteboard_delete',jsonb_build_object('b',pg_temp.b()))$$,'22023','whiteboardInvalid','and deletes none');
select is(coalesce(current_setting('request.jwt.claim.sub',true),''),'','what it asked as is let go after each call');

-- Once for its key.
select is(pg_temp.change(3,'change-01','t1',pg_temp.put(9))->'repeated','true'::jsonb,'the same key changes the board once');
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b() and not removed),3,'and nothing is added by the second');
select is((select agent_id from public.whiteboard_items where board_id=pg_temp.b() and id=pg_temp.n(1)),'a5051000-0000-4000-8000-000000000001'::uuid,'a thing keeps which Agent put it there');

-- Worked out on the board as it was read (#5240): one a person changed since is changed by nothing until it is read again.
create function pg_temp.seq() returns bigint language sql as $$ select seq from public.whiteboards where id=pg_temp.b() $$;
create function pg_temp.read_at(at bigint, key text) returns jsonb language sql as $$
 select pg_temp.nora(3,'whiteboard_apply',jsonb_build_object('b',pg_temp.b(),'key',key,'turn','t1','read',at,'acts',jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(2),'set','{"data":{"note":"From the Agent"}}'::jsonb)))) $$;
select throws_ok($$select pg_temp.read_at(pg_temp.seq()-1,'read-0001')$$,'55000','whiteboardMoved','a change worked out on an older board is refused');
select is((select data->>'note' from public.whiteboard_items where board_id=pg_temp.b() and id=pg_temp.n(2)),null,'and writes nothing');
select is(pg_temp.nora(3,'whiteboard_spent','{"key":"read-0001"}'),null,'and its key is not spent');
select lives_ok($$select pg_temp.read_at(pg_temp.seq(),'read-0001')$$,'worked out on the board as it is, it is made');
select is(pg_temp.read_at(1,'read-0001')->'repeated','true'::jsonb,'and sent again it is only said to be there');
select pg_temp.nora(3,'whiteboard_apply',jsonb_build_object('b',pg_temp.b(),'key','read-0002','turn','t1','acts',jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.root(),'set','{"data":{"title":"Launch map"}}'::jsonb))));
select is(pg_temp.nora(3,'whiteboard_changes',jsonb_build_object('b',pg_temp.b(),'since',9007199254740991))->'board'->'topic','"Launch map"'::jsonb,'a board nobody named says its central topic, with none of its items (#5246)');
update public.whiteboard_agent_changes set deed=null where key in ('read-0001','read-0002');

-- Its undo: what each thing was, for who may change the board.
select pg_temp.change(3,'change-03','t1',jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"title":"New words"}}'::jsonb),'{"op":"board","set":{"title":"Coffee"}}'::jsonb);
set local role authenticated;
select pg_temp.act_as(3);
select is(jsonb_array_length(public.whiteboard_turn(pg_temp.b(),'t1')),2,'a turn is told change by change');
select is((select jsonb_build_array(x->'from'->'data'->'title',x->'to'->'data'->'title') from jsonb_array_elements(public.whiteboard_turn(pg_temp.b(),'t1')->1->'things') x),'["Words","New words"]'::jsonb,'each thing as it was and as it became');
select is(public.whiteboard_turn(pg_temp.b(),'t1')->1->'board','{"from":{"title":null,"grows":null},"to":{"title":"Coffee","grows":null}}'::jsonb,'and the board''s own name');
select is(public.whiteboard_changes(pg_temp.b())->'board'->'drew'->>'turn','t1','the board says which turn can be taken back');
select pg_temp.act_as(5);
select throws_ok($$select public.whiteboard_turn(pg_temp.b(),'t1')$$,'P0002','whiteboardNotFound','nobody else reads it');
select pg_temp.act_as(3);
select public.whiteboard_turn_undone(pg_temp.b(),'t1');
select is(public.whiteboard_changes(pg_temp.b())->'board'->'drew','null'::jsonb,'taken back, it is offered no more');
select public.whiteboard_share(pg_temp.b(),true);
select pg_temp.act_as(4);
select throws_ok($$select public.whiteboard_turn(pg_temp.b(),'t1')$$,'42501','whiteboardReadOnly','a Viewer takes nothing back');
reset role;
select pg_temp.change(3,'change-04','t2',pg_temp.put(3)); select pg_temp.change(3,'change-05','t3',pg_temp.put(4));
select is((select array_agg(turn) from public.whiteboard_agent_changes where board_id=pg_temp.b() and deed is not null),array['t3'],'only the last turn keeps what was there');

-- Shared: a Viewer's Agent reads, and one nobody asked reads and changes, and makes the Company's boards.
select is(jsonb_array_length(pg_temp.nora(4,'whiteboard_list')),1,'asked by a Viewer it reads a shared board');
select throws_ok($$select pg_temp.change(4,'change-06','t4',pg_temp.put(5))$$,'42501','whiteboardReadOnly','and changes none');
select throws_ok($$select pg_temp.nora(4,'whiteboard_make','{"key":"make-0002","turn":"t4"}')$$,'42501','whiteboardReadOnly','and makes none');
select lives_ok($$select pg_temp.change(null,'change-07','t5',pg_temp.put(5))$$,'in a Run nobody''s message started it changes a shared board');
select set_config('test.ours',pg_temp.nora(null,'whiteboard_make','{"key":"make-0003","turn":"t5"}')#>>'{}',true);
select is((select jsonb_build_array(made_by,shared) from public.whiteboards where id=current_setting('test.ours')::uuid),'[null,true]'::jsonb,'and a board it makes there is the Company''s');
select throws_ok($$select public.whiteboard_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-boards","sessions":["a-team-chat"],"asked":false,"mixed":true}','whiteboard_make','{"key":"make-0004","turn":"t5"}')$$,'42501','whiteboardNotAsked','but none where two people''s words are together, for whose it would be cannot be told');

-- An arrow joins two things and goes with either (#5052); a loose thing hangs under nothing.
select pg_temp.change(3,'change-08','t6',pg_temp.put(6,'note'),pg_temp.put(7,'arrow',jsonb_build_object('from',pg_temp.n(6),'to',pg_temp.n(1))));
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b() and kind='arrow' and not removed),1,'an arrow joins a loose thing and a node');
select pg_temp.change(3,'change-09','t6',jsonb_build_object('op','remove','ids',jsonb_build_array(pg_temp.n(6))));
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b() and kind='arrow' and not removed),0,'and goes with either end');
select pg_temp.change(3,'change-10','t6',pg_temp.put(8,'arrow',jsonb_build_object('from',pg_temp.n(6),'to',pg_temp.n(1))));
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b() and kind='arrow' and not removed),0,'one to a thing that is gone is not kept');

-- A copy leaves behind which work a node is joined to (#5053).
select pg_temp.change(3,'change-11','t6',jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"join":"task:t_1"}}'::jsonb));
set local role authenticated;
select pg_temp.act_as(3);
select set_config('test.copy',public.whiteboard_copy(pg_temp.b(),'Copy')::text,true);
reset role;
select is((select count(*)::int from public.whiteboard_items where data ? 'join' and board_id in (pg_temp.b(),current_setting('test.copy')::uuid)),1,'a copy leaves the join behind');
select is((select data->>'title' from public.whiteboard_items where board_id=current_setting('test.copy')::uuid and id=pg_temp.n(1)),'New words','and keeps the words');

-- Archived by an Agent; a deleted board's images are listed to go (#5052).
select lives_ok($$select pg_temp.nora(3,'whiteboard_archive',jsonb_build_object('b',pg_temp.b(),'key','change-12.archived','turn','t6'))$$,'it archives a board');
select is(pg_temp.nora(3,'whiteboard_changes',jsonb_build_object('b',pg_temp.b()))->'board'->'drew'->>'archived','true','which is among what its turn did, to be taken back');
select is(pg_temp.nora(3,'whiteboard_spent','{"key":"change-12"}')#>>'{}',pg_temp.b()::text,'and spends its key');
set local role authenticated; select pg_temp.act_as(3); select public.whiteboard_archive(pg_temp.b(),false); reset role;
select pg_temp.nora(3,'whiteboard_archive',jsonb_build_object('b',pg_temp.b(),'key','change-12.archived','turn','t6'));
select is((select archived_since from public.whiteboards where id=pg_temp.b()),null,'asked again with the same key, a board a person restored stays');
select lives_ok($$select pg_temp.nora(3,'whiteboard_archive',jsonb_build_object('b',pg_temp.b(),'key','change-13.archived','turn','t7'))$$,'with another it is archived again');
set local role authenticated;
select pg_temp.act_as(3);
select public.whiteboard_delete(pg_temp.b());
reset role;
select is((select count(*)::int from public.whiteboard_image_drops where board_id=pg_temp.b()),1,'a board deleted for good leaves its images to the worker');
select is((select count(*)::int from public.whiteboard_agent_changes where board_id=pg_temp.b()),0,'and none of what Agents did to it');
select * from finish();
rollback;
