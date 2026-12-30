begin;
create extension if not exists pgtap with schema extensions;
select plan(63);
-- #5050 (ADR 0091): a private whiteboard is its maker's alone, the Administrator included in "nobody else"; a shared one
-- is read by every Member and changed by who may make a Task; only its maker shares it; a Guest and another Company
-- reach none; each change takes the board's next number and two people's changes to different things both stay.
-- The people: 1 an Administrator, 2 a Manager, 3 and 5 Contributors, 4 a Viewer of the Company; 5 is in another too.
create function pg_temp.act_as(n int) returns void language sql as $$
 select set_config('request.jwt.claims','{"aal":"aal1"}',true),set_config('request.jwt.claim.sub','20000000-0000-0000-0000-00000000000'||n,true) $$;
create function pg_temp.b() returns uuid language sql as $$ select current_setting('test.b')::uuid $$;
create function pg_temp.root() returns uuid language sql as $$ select current_setting('test.root')::uuid $$;
create function pg_temp.n(k int) returns uuid language sql as $$ select ('b0500000-0000-4000-8000-00000000000'||k)::uuid $$;
create function pg_temp.add(k int, under uuid, words text) returns jsonb language sql as $$
 select jsonb_build_array(jsonb_build_object('op','put','id',pg_temp.n(k),'kind','topic','parent',under,'rank',k,'data',jsonb_build_object('title',words))) $$;
create function pg_temp.words(k int) returns text language sql as $$
 select i->'data'->>'title' from jsonb_array_elements(public.whiteboard_changes(pg_temp.b())->'items') i where i->>'id'=pg_temp.n(k)::text $$;
create function pg_temp.under(k int) returns text language sql as $$
 select i->>'parent' from jsonb_array_elements(public.whiteboard_changes(pg_temp.b())->'items') i where i->>'id'=pg_temp.n(k)::text $$;
grant execute on function pg_temp.act_as(int),pg_temp.b(),pg_temp.root(),pg_temp.n(int),pg_temp.add(int,uuid,text),pg_temp.words(int),pg_temp.under(int) to authenticated;

select ok(not has_table_privilege('authenticated','public.whiteboards','insert,update,delete') and not has_table_privilege('authenticated','public.whiteboard_items','insert,update,delete')
 and not has_table_privilege('anon','public.whiteboards','select') and not has_table_privilege('anon','public.whiteboard_items','select'),'the tables take no write, and an unsigned visitor reads none');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'whiteboard%' and has_function_privilege('anon',p.oid,'execute')),0,'an unsigned visitor calls none of the functions');

set local role authenticated;
select pg_temp.act_as(3);
select lives_ok($$select set_config('test.b',public.whiteboard_make('10000000-0000-0000-0000-000000000001')::text,true)$$,'a Contributor makes a whiteboard');
select set_config('test.root',public.whiteboard_changes(pg_temp.b())->'board'->>'root',true);
select is((select jsonb_build_array(d->'board'->'shared',d->'board'->'mine',d->'board'->'edits',jsonb_array_length(d->'items'),d->'items'->0->'kind') from public.whiteboard_changes(pg_temp.b()) d),
 '[false,true,true,1,"topic"]'::jsonb,'it is theirs alone, open to their changes, with its central topic');
select is(jsonb_array_length(public.whiteboard_apply(pg_temp.b(),pg_temp.add(1,pg_temp.root(),'One'),1)->'items'),1,'a change answers with what changed and no more');
select is(pg_temp.words(1),'One','and is kept');
select is(public.whiteboard_kinds(pg_temp.b(),array[pg_temp.n(1),pg_temp.n(9)]),jsonb_build_object(pg_temp.n(1),'topic'),'the kinds of the things named are told, one that is not there left out');

-- Private: nobody else, by a table or by a function.
select pg_temp.act_as(1);
select is((select count(*)::int from public.whiteboards),0,'an Administrator reads no private board of another''s');
select is((select count(*)::int from public.whiteboard_items),0,'and nothing on it');
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','to them it does not exist');
select throws_ok($$select public.whiteboard_changes('b0500000-0000-4000-8000-0000000000ff')$$,'P0002','whiteboardNotFound','as one that does not exist at all');
select throws_ok($$select public.whiteboard_kinds(pg_temp.b(),array[pg_temp.root()])$$,'P0002','whiteboardNotFound','by any function');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),pg_temp.add(2,pg_temp.root(),'x'))$$,'P0002','whiteboardNotFound','nor do they change it');
select throws_ok($$select public.whiteboard_share(pg_temp.b(),true)$$,'P0002','whiteboardNotFound','share it');
select throws_ok($$select public.whiteboard_archive(pg_temp.b(),true)$$,'P0002','whiteboardNotFound','archive it');
select throws_ok($$select public.whiteboard_delete(pg_temp.b())$$,'P0002','whiteboardNotFound','delete it');
select throws_ok($$select public.whiteboard_copy(pg_temp.b(),'x')$$,'P0002','whiteboardNotFound','copy it');
select throws_ok($$select public.whiteboard_opened(pg_temp.b())$$,'P0002','whiteboardNotFound','or open it');
select is(public.whiteboard_list('10000000-0000-0000-0000-000000000001'),'[]'::jsonb,'and it is not in their list');

-- Shared: every Member reads it, who may make a Task changes it, only its maker shares it.
select pg_temp.act_as(3);
select lives_ok($$select public.whiteboard_share(pg_temp.b(),true)$$,'its maker shares it');
select pg_temp.act_as(4);
select is(pg_temp.words(1),'One','a Viewer reads a shared board');
select is((select count(*)::int from public.whiteboard_items),2,'and its rows');
select is(public.whiteboard_changes(pg_temp.b())->'board'->'edits','false'::jsonb,'with no right to change it');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),pg_temp.add(2,pg_temp.root(),'x'))$$,'42501','whiteboardReadOnly','a Viewer changes nothing');
select throws_ok($$select public.whiteboard_make('10000000-0000-0000-0000-000000000001')$$,'42501','whiteboardReadOnly','makes no board');
select throws_ok($$select public.whiteboard_copy(pg_temp.b(),'x')$$,'42501','whiteboardReadOnly','copies none');
select throws_ok($$select public.whiteboard_archive(pg_temp.b(),true)$$,'42501','whiteboardReadOnly','and archives none');
select lives_ok($$select public.whiteboard_opened(pg_temp.b())$$,'their opening of it counts');
select pg_temp.act_as(5);
select lives_ok($$select public.whiteboard_apply(pg_temp.b(),pg_temp.add(2,pg_temp.n(1),'Two'))$$,'another Contributor changes a shared board');
select throws_ok($$select public.whiteboard_share(pg_temp.b(),false)$$,'42501','whiteboardNotYours','but does not make it private again');
select pg_temp.act_as(1);
select throws_ok($$select public.whiteboard_share(pg_temp.b(),false)$$,'42501','whiteboardNotYours','and nor does an Administrator');

-- Two people at once: each writes what they changed alone.
select pg_temp.act_as(3);
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"title":"One of theirs"}}'::jsonb)));
select pg_temp.act_as(5);
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(2),'set','{"data":{"title":"Two of mine","color":"teal"}}'::jsonb)));
select is(pg_temp.words(1)||' / '||pg_temp.words(2),'One of theirs / Two of mine','two people who change different nodes both keep their change');
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"title":"The later"}}'::jsonb)));
select pg_temp.act_as(3);
select is(pg_temp.words(1),'The later','on one node the last saved stays');
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(2),'set','{"data":{"note":"More"},"x":40,"y":-12}'::jsonb)));
select is((select i->'data' from jsonb_array_elements(public.whiteboard_changes(pg_temp.b())->'items') i where i->>'id'=pg_temp.n(2)::text),
 '{"title":"Two of mine","color":"teal","note":"More"}'::jsonb,'and a change of one word of a node keeps the others');
select is((select jsonb_agg(i->>'id') from jsonb_array_elements(public.whiteboard_changes(pg_temp.b(),(public.whiteboard_changes(pg_temp.b())->'board'->>'seq')::bigint-1)->'items') i),
 jsonb_build_array(pg_temp.n(2)),'a reader asks for what came after the number they hold');

-- The shape of the map holds whatever two people do.
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set',jsonb_build_object('parent',pg_temp.n(2)))));
select is(pg_temp.under(1),pg_temp.root()::text,'a branch is not hung under itself');
select public.whiteboard_apply(pg_temp.b(),pg_temp.add(3,pg_temp.n(2),'Three'));
select set_config('test.seq',public.whiteboard_changes(pg_temp.b())->'board'->>'seq',true);
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','remove','ids',jsonb_build_array(pg_temp.n(1),pg_temp.n(2),pg_temp.root()))));
select is(pg_temp.under(3),pg_temp.root()::text,'what another person added to a branch being deleted moves up and stays');
select is((select count(*)::int from jsonb_array_elements(public.whiteboard_changes(pg_temp.b(),current_setting('test.seq')::bigint)->'items') i where (i->>'removed')::boolean),2,'an open board is told what went, the central topic never');
reset role;
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b() and removed and data<>'{}'),0,'a deleted node keeps no words');
set local role authenticated;
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"title":"Ghost"}}'::jsonb)));
select is(pg_temp.words(1),null,'a change to a deleted node brings nothing back');
select public.whiteboard_apply(pg_temp.b(),pg_temp.add(1,pg_temp.root(),'Back'));
select is(pg_temp.words(1),'Back','an undo of the delete does');
-- A kind nobody has written yet is one more row.
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','put','id',pg_temp.n(4),'kind','sticky-note','x',5,'y',6,'data','{"words":"later"}'::jsonb)));
select is((select i->>'kind' from jsonb_array_elements(public.whiteboard_changes(pg_temp.b())->'items') i where i->>'id'=pg_temp.n(4)::text),'sticky-note','a new kind of thing needs no change here');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"link":"javascript:alert(1)"}}'::jsonb)))$$,'23514',null,'a link is a web address or it is refused');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),'[{"op":"drop"}]')$$,'22023','whiteboardInvalid','an act it does not know is refused');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),'[]')$$,'22023','whiteboardInvalid','and so is none');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),(select jsonb_agg(jsonb_build_object('op','put','id',gen_random_uuid(),'kind','topic','parent',pg_temp.root())) from generate_series(1,501)))$$,'22023','whiteboardInvalid','and so are more than 500 at once');
select lives_ok($$select public.whiteboard_apply(pg_temp.b(),'[{"op":"board","set":{"title":"  Launch  ","grows":"left"}}]')$$,'a board is named and told which way to grow');
select is((select jsonb_build_array(d->'board'->'title',d->'board'->'grows') from public.whiteboard_changes(pg_temp.b()) d),'["Launch","left"]'::jsonb,'and keeps both');

-- A copy is the copier's own, private, with the same map.
select pg_temp.act_as(5);
select set_config('test.copy',public.whiteboard_copy(pg_temp.b(),'Launch copy')::text,true);
select is((select jsonb_build_array(d->'board'->'title',d->'board'->'mine',d->'board'->'shared',jsonb_array_length(d->'items')) from public.whiteboard_changes(current_setting('test.copy')::uuid) d),
 '["Launch copy",true,false,4]'::jsonb,'a copy is theirs alone and holds what the board holds');
select is(jsonb_array_length(public.whiteboard_list('10000000-0000-0000-0000-000000000001')),2,'their list shows their own and the shared one');

-- Archive and delete.
select throws_ok($$select public.whiteboard_delete(current_setting('test.copy')::uuid)$$,'55000','whiteboardNotArchived','a board that is not archived is not deleted');
select lives_ok($$select public.whiteboard_archive(pg_temp.b(),true)$$,'who may change a shared board archives it');
select throws_ok($$select public.whiteboard_apply(pg_temp.b(),pg_temp.add(5,pg_temp.root(),'x'))$$,'55000','whiteboardArchived','an archived board takes no change');
select throws_ok($$select public.whiteboard_delete(pg_temp.b())$$,'42501','whiteboardNotYours','one who neither made it nor administers does not delete it');
select lives_ok($$select public.whiteboard_archive(pg_temp.b(),false)$$,'it is restored');
select public.whiteboard_archive(pg_temp.b(),true);
select pg_temp.act_as(1);
select lives_ok($$select public.whiteboard_delete(pg_temp.b())$$,'an Administrator deletes a shared one that is archived');
reset role;
select is((select count(*)::int from public.whiteboard_items where board_id=pg_temp.b()),0,'with all that was on it');

-- Another Company, a Guest, and a person who left.
set local role authenticated;
select pg_temp.act_as(5);
select set_config('test.b',public.whiteboard_make('10000000-0000-0000-0000-000000000003')::text,true);
select public.whiteboard_share(pg_temp.b(),true);
select pg_temp.act_as(3);
select is((select count(*)::int from public.whiteboards)+jsonb_array_length(public.whiteboard_list('10000000-0000-0000-0000-000000000003')),0,'a board of another Company is not theirs to read');
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','by any function');
reset role;
insert into public.company_guests(company_id,person_id) values ('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003');
set local role authenticated;
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','a Guest of that Company reaches none');
select pg_temp.act_as(5);
select set_config('test.b',current_setting('test.copy'),true);
reset role;
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000005';
set local role authenticated;
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','a person who left reads their private board no more');
select pg_temp.act_as(1);
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','and it opens to nobody, as their private Conversations do not');
reset role;
select is((select count(*)::int from public.whiteboards where id=pg_temp.b()),1,'it is kept for their return');
select * from finish();
rollback;
