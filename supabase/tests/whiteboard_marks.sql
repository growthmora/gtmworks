begin;
create extension if not exists pgtap with schema extensions;
select plan(51);
-- #5241 (ADR 0095): who agreed to a node of a whiteboard, to which words, and when it is looked at again. The person and the
-- time are the server's; a node that changed since it was read is agreed to by nobody; an Agent does none of it; a person takes
-- back their own last mark alone; and marks are read with their board or not at all.
-- The people: 1 an Administrator, 2 a Manager, 3 and 5 Contributors, 4 a Viewer of the Company; 5 is in another too.
insert into auth.users(id,email) values ('b5241000-0000-0000-0000-0000000000ee','elsewhere@example.test');
insert into public.people(id,name) values ('b5241000-0000-0000-0000-0000000000ee','Somebody Elsewhere');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','b5241000-0000-0000-0000-0000000000ee','contributor');
create function pg_temp.act_as(n int) returns void language sql as $$
 select set_config('request.jwt.claims','{"aal":"aal1"}',true),set_config('request.jwt.claim.sub','20000000-0000-0000-0000-00000000000'||n,true) $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('20000000-0000-0000-0000-00000000000'||n)::uuid $$;
create function pg_temp.b() returns uuid language sql as $$ select current_setting('test.b')::uuid $$;
create function pg_temp.n(k int) returns uuid language sql as $$ select ('b5241000-0000-4000-8000-00000000000'||k)::uuid $$;
create function pg_temp.put(k int, title text, note text, level text) returns jsonb language sql as $$
 select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','put','id',pg_temp.n(k),'kind','topic','parent',null,'rank',k,'data',jsonb_build_object('title',title,'note',note,'level',level)))) $$;
create function pg_temp.edit(k int, data jsonb) returns jsonb language sql as $$
 select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(k),'set',jsonb_build_object('data',data)))) $$;
create function pg_temp.node(k int) returns jsonb language sql as $$
 select i from jsonb_array_elements(public.whiteboard_changes(pg_temp.b())->'items') i where i->>'id'=pg_temp.n(k)::text $$;
create function pg_temp.last(k int) returns jsonb language sql as $$ select pg_temp.node(k)->'marks'->0 $$;
-- What a page that has just heard of everything holds of a node.
create function pg_temp.saw(k int) returns jsonb language sql as $$
 select jsonb_build_object('title',i->'data'->'title','note',i->'data'->'note','level',i->'data'->'level','mark',i->'marks'->0->'id') from pg_temp.node(k) i $$;
create function pg_temp.mark(k int, how text, why text default null, today date default null) returns jsonb language sql as $$
 select public.whiteboard_mark(pg_temp.b(),pg_temp.n(k),how,pg_temp.saw(k),why,today) $$;
create function pg_temp.utc() returns date language sql as $$ select (now() at time zone 'utc')::date $$;

grant execute on all functions in schema pg_temp to authenticated;

select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('whiteboard_to_mark','whiteboard_last_mark','whiteboard_marked') and has_function_privilege('authenticated',p.oid,'execute')),0,'the parts of the functions are nobody''s to call');

set local role authenticated;
select pg_temp.act_as(3);
select set_config('test.b',public.whiteboard_make('10000000-0000-0000-0000-000000000001')::text,true);
select pg_temp.put(1,'Forty schools','## Why'||chr(10)||'They stay.','goal'), pg_temp.put(2,'No discounts','Never.','decision'), pg_temp.put(3,'Call them','','work'), pg_temp.put(4,'A thought','',null);
select throws_ok($$select 1 from public.whiteboard_marks$$,'42501',null,'the table is read by nobody');
select is(pg_temp.node(1)->'marks',null,'a node nobody agreed to has no mark');
select is(public.whiteboard_changes(pg_temp.b())->'board'->'people','null'::jsonb,'and the board names nobody');

-- Agreeing.
select set_config('test.seq',public.whiteboard_changes(pg_temp.b())->'board'->>'seq',true);
select is((select jsonb_build_array(jsonb_array_length(d->'items'),d->'items'->0->'id') from public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'agreed',pg_temp.saw(1),null,null,current_setting('test.seq')::bigint) d),jsonb_build_array(1,pg_temp.n(1)),'agreeing answers with the node alone, as a change of the board');
select is((select jsonb_build_array(m->'how',m->'by',m->'owner',m->'look') from pg_temp.last(1) m),jsonb_build_array('agreed',pg_temp.p(3),pg_temp.p(3),pg_temp.utc()+90),'kept with who is signed in, who owns it from then on, and a Goal''s day 90 days on');
select ok((pg_temp.last(1)->>'at')::timestamptz between now() and clock_timestamp(),'at the database''s own time');
select ok(not pg_temp.last(1) ?| array['title','note','level','why'],'the words are the node''s own, so they are not told twice');
select is((public.whiteboard_changes(pg_temp.b())->'board'->'people'->pg_temp.p(3)::text->>'here')::boolean,true,'the board names the person, who is in the Company');
select is(pg_temp.mark(2,'agreed',null,pg_temp.utc()+1) is not null and (pg_temp.last(2)->>'look')::date=pg_temp.utc()+31,true,'a Decision''s day is 30 days on from the day it is where the person is');
select is(public.whiteboard_unmark(pg_temp.b(),pg_temp.n(2),(pg_temp.last(2)->>'id')::bigint) is not null and pg_temp.node(2)->'marks' is null,true,'taken back, it has no mark');
select is(pg_temp.mark(2,'agreed',null,'2001-01-01') is not null and (pg_temp.last(2)->>'look')::date=pg_temp.utc()+29,true,'a day that is nobody''s today is brought to the nearest that is');
select throws_ok($$select pg_temp.mark(3,'agreed')$$,'22023','whiteboardInvalid','Work is agreed to by nobody');
select throws_ok($$select pg_temp.mark(4,'agreed')$$,'22023','whiteboardInvalid','nor a node with no level');
select throws_ok($$select pg_temp.mark(1,'loved')$$,'22023','whiteboardInvalid','nor in another way');

-- The words that were seen.
select set_config('test.saw',pg_temp.saw(1)::text,true);
select pg_temp.edit(1,'{"title":"Fifty schools"}');
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'agreed',current_setting('test.saw')::jsonb)$$,'55000','whiteboardNodeChanged','words that changed since are agreed to by nobody');
select is((select jsonb_build_array(jsonb_array_length(pg_temp.node(1)->'marks'),m->'title',m ? 'note') from pg_temp.last(1) m),'[1,"Forty schools",false]'::jsonb,'and nothing is kept: the words agreed to before stay, told where they differ');
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'agreed',pg_temp.saw(1)-'mark')$$,'55000','whiteboardNodeChanged','nor by a page that has not heard of the last mark');
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(9),'agreed','{"title":"x","level":"goal"}')$$,'55000','whiteboardNodeChanged','nor a node that is not there');
select pg_temp.mark(1,'agreed'), pg_temp.edit(1,'{"title":"Sixty schools","note":"Now."}'), pg_temp.mark(1,'agreed');
select is((select jsonb_agg(jsonb_build_array(m->'title',m->'note')) from jsonb_array_elements(pg_temp.node(1)->'marks') m),
 jsonb_build_array(jsonb_build_array(null,null),jsonb_build_array('Fifty schools','## Why'||chr(10)||'They stay.'),jsonb_build_array('Forty schools',null)),'three agreements in a row: each one''s words where they are not those of the one after it');

-- Keeping and stopping.
select pg_temp.act_as(3); select public.whiteboard_share(pg_temp.b(),true);
select pg_temp.act_as(2);
select pg_temp.mark(1,'kept');
select is((select jsonb_build_array(m->'how',m->'by',m->'owner',m->'look') from pg_temp.last(1) m),jsonb_build_array('kept',pg_temp.p(2),pg_temp.p(3),pg_temp.utc()+90),'kept by another person, it is still its owner''s');
select throws_ok(format('select public.whiteboard_unmark(pg_temp.b(),pg_temp.n(1),%s)',pg_temp.node(1)->'marks'->1->>'id'),'55000','whiteboardNodeChanged','a mark that is not the last is not taken back');
select pg_temp.act_as(3);
select throws_ok(format('select public.whiteboard_unmark(pg_temp.b(),pg_temp.n(1),%s)',pg_temp.last(1)->>'id'),'42501','whiteboardNotYours','nor is another person''s');
select pg_temp.mark(1,'stopped','  They will'||chr(10)||' not pay.  ');
select is((select jsonb_build_array(m->'how',m->'why',m ? 'look',m->'owner') from pg_temp.last(1) m),jsonb_build_array('stopped','They will not pay.',false,pg_temp.p(3)),'stopped, with why as one line, and no day');
select throws_ok($$select pg_temp.mark(1,'kept')$$,'22023','whiteboardInvalid','what was stopped is not kept');
select throws_ok($$select pg_temp.mark(1,'stopped')$$,'22023','whiteboardInvalid','nor stopped again');
select throws_ok(format('select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),%s,pg_temp.p(2))',pg_temp.last(1)->>'id'),'22023','whiteboardInvalid','and nobody is given it');
select pg_temp.mark(1,'agreed');
select is(pg_temp.last(1)->>'how','agreed','agreeing takes it up again');
select pg_temp.put(5,'Not this one','','strategy'), pg_temp.mark(5,'stopped','   ');
select is((select jsonb_build_array(m->'how',m ? 'why',m ? 'owner') from pg_temp.last(5) m),'["stopped",false,false]'::jsonb,'a proposed one is stopped too, with no reason and nobody''s');

-- The owner and the day.
select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),(pg_temp.last(1)->>'id')::bigint,pg_temp.p(4),null);
select is((select jsonb_build_array(m->'owner',m->'look',m->'by') from pg_temp.last(1) m),jsonb_build_array(pg_temp.p(4),pg_temp.utc()+90,pg_temp.p(3)),'another owner, a Viewer too, leaves the day and who agreed');
select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),(pg_temp.last(1)->>'id')::bigint,null,pg_temp.utc());
select is((select jsonb_build_array(m->'owner',m->'look') from pg_temp.last(1) m),jsonb_build_array(pg_temp.p(4),pg_temp.utc()),'and another day the owner');
select throws_ok(format('select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),%s,%L)',pg_temp.last(1)->>'id','20000000-0000-0000-0000-0000000000ff'),'22023','whiteboardInvalid','the owner is a person of the Company');
select throws_ok(format('select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),%s,null,%L)',pg_temp.last(1)->>'id',pg_temp.utc()-5),'22023','whiteboardInvalid','and the day none that has gone');
select throws_ok(format('select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),%s,pg_temp.p(3))',(pg_temp.last(1)->>'id')::bigint-1),'55000','whiteboardNodeChanged','on the last mark alone');

-- Who may only read, and who may not.
select pg_temp.act_as(4);
select is(pg_temp.last(1)->>'how','agreed','a Viewer reads who agreed on a shared board');
select throws_ok($$select pg_temp.mark(1,'kept')$$,'42501','whiteboardReadOnly','and keeps nothing, though it is theirs');
select throws_ok(format('select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),%s,pg_temp.p(3))',pg_temp.last(1)->>'id'),'42501','whiteboardReadOnly','nor gives it to another');
select set_config('test.mark',pg_temp.last(1)->>'id',true);
select set_config('request.jwt.claim.sub','b5241000-0000-0000-0000-0000000000ee',true);
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','a person of another Company reads none, of a shared board either');
select pg_temp.act_as(3); select public.whiteboard_share(pg_temp.b(),false);
select pg_temp.act_as(1);
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','a private board''s marks are not another Member''s to read');
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'agreed','{}')$$,'P0002','whiteboardNotFound','nor to add to');
select throws_ok($$select public.whiteboard_unmark(pg_temp.b(),pg_temp.n(1),current_setting('test.mark')::bigint)$$,'P0002','whiteboardNotFound','or take from');
select set_config('request.jwt.claim.sub','b5241000-0000-0000-0000-0000000000ee',true);
select throws_ok($$select public.whiteboard_changes(pg_temp.b())$$,'P0002','whiteboardNotFound','and not a person''s of another Company');

-- An Agent, though the person it answers may do it.
select pg_temp.act_as(3);
select set_config('gtmworks.whiteboard_agent','30000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'kept','{}')$$,'42501','whiteboardByPerson','an Agent agrees to nothing');
select throws_ok($$select public.whiteboard_unmark(pg_temp.b(),pg_temp.n(1),current_setting('test.mark')::bigint)$$,'42501','whiteboardByPerson','takes nothing back');
select throws_ok($$select public.whiteboard_own(pg_temp.b(),pg_temp.n(1),current_setting('test.mark')::bigint,pg_temp.p(3))$$,'42501','whiteboardByPerson','and gives nothing to anybody');
select set_config('gtmworks.whiteboard_agent','',true);

-- Deleted and brought back, copied, left, archived, and gone for good.
select public.whiteboard_apply(pg_temp.b(),jsonb_build_array(jsonb_build_object('op','remove','ids',jsonb_build_array(pg_temp.n(1)))));
select throws_ok($$select public.whiteboard_mark(pg_temp.b(),pg_temp.n(1),'agreed','{}')$$,'55000','whiteboardNodeChanged','a deleted node is agreed to by nobody');
select pg_temp.put(1,'Sixty schools','Now.','goal');
select is((select jsonb_build_array(jsonb_array_length(pg_temp.node(1)->'marks'),m ? 'title') from pg_temp.last(1) m),'[6,false]'::jsonb,'one brought back has all it had');
select set_config('test.copy',public.whiteboard_copy(pg_temp.b(),'Copy')::text,true);
select is((select count(*)::int from jsonb_array_elements(public.whiteboard_changes(current_setting('test.copy')::uuid)->'items') i where i ? 'marks'),0,'a copy starts with nothing agreed');
reset role;
update public.members set removed_at=now() where person_id=pg_temp.p(4) and company_id='10000000-0000-0000-0000-000000000001';
set local role authenticated; select pg_temp.act_as(3);
select is((select jsonb_build_array(d->'board'->'people'->pg_temp.p(4)::text->'here',(d->'board'->'people'->pg_temp.p(4)::text->>'name')<>'') from public.whiteboard_changes(pg_temp.b()) d),'[false,true]'::jsonb,'who left is named still, and is told to be gone');
select public.whiteboard_archive(pg_temp.b(),true);
select throws_ok($$select pg_temp.mark(1,'kept')$$,'55000','whiteboardArchived','an archived board is agreed to no more');
select public.whiteboard_delete(pg_temp.b());
reset role;
select is((select count(*)::int from public.whiteboard_marks where board_id=pg_temp.b()),0,'and one deleted for good takes its marks with it');
select * from finish();
rollback;
