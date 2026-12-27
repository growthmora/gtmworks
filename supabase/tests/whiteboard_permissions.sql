begin;
create extension if not exists pgtap with schema extensions;
select plan(89);
-- #5427 (ADR 0100): a Standing permission: an Administrator lets the Routines they pick of one Agent use one whiteboard they may
-- read. Who may write one, where it holds, what ends it, and what is told of it. 1 Administrator, 2 Manager, 3 and 5
-- Contributors (5 is made a second Administrator), 4 Viewer.
insert into public.company_profiles(company_id,profile) values ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001') on conflict do nothing;
insert into public.agent_profiles(agent_id,company_id) values ('a5427000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001'),('a5427000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5427000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','e5427000-0000-4000-8000-000000000001','Nora',false,'ag-a5427000000040008000000000000001'),
 ('a5427000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','e5427000-0000-4000-8000-000000000002','Sami',false,'ag-a5427000000040008000000000000002'),
 ('a5427000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','e5427000-0000-4000-8000-000000000003','Shared',false,'shared-profile');
insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a5427000-0000-4000-8000-000000000001'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a5427000-0000-4000-8000-000000000001');
create function pg_temp.c() returns uuid language sql as $$ select '10000000-0000-0000-0000-000000000001'::uuid $$;
create function pg_temp.nora() returns uuid language sql as $$ select 'a5427000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.person(n int) returns uuid language sql as $$ select ('20000000-0000-0000-0000-00000000000'||n)::uuid $$;
create function pg_temp.act_as(n int, client text default null) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_strip_nulls(jsonb_build_object('aal','aal1','client_id',client))::text,true),set_config('request.jwt.claim.sub',coalesce(pg_temp.person(n)::text,''),true) $$;
create function pg_temp.board(name text) returns uuid language sql as $$ select current_setting('test.'||name)::uuid $$;
create function pg_temp.print(k text) returns text language sql as $$ select encode(sha256(k::bytea),'hex') $$;
create function pg_temp.picked(variadic ids text[]) returns jsonb language sql as $$ select jsonb_agg(jsonb_build_object('id',id,'print',pg_temp.print(id))) from unnest(ids) id $$;
create function pg_temp.give(board uuid, writes boolean default true, words text default null, agent uuid default pg_temp.nora(), routines jsonb default pg_temp.picked('aaaaaa')) returns uuid language sql as $$
 select public.give_whiteboard_permission(pg_temp.c(),agent,board,writes,words,routines) $$;
-- Nora in a Run: of the Routine that was picked, unless `more` says otherwise.
create function pg_temp.asks(call text, args jsonb default '{}', more jsonb default '{}') returns jsonb language sql as $$
 select public.whiteboard_for_agent(jsonb_build_object('company',pg_temp.c(),'profile','ag-a5427000000040008000000000000001','sessions','["run-1"]'::jsonb,'asked',false,
  'routine','aaaaaa','name','Weekly look','print',pg_temp.print('aaaaaa'),'now',pg_temp.print('aaaaaa')) || more,call,args) $$;
create function pg_temp.reads(board uuid, more jsonb default '{}') returns jsonb language sql as $$ select pg_temp.asks('whiteboard_changes',jsonb_build_object('b',board),more) $$;
create function pg_temp.seq(board uuid) returns bigint language sql as $$ select w.seq from public.whiteboards w where w.id = board $$;
create function pg_temp.n(k int) returns uuid language sql as $$ select ('b5427000-0000-4000-8000-00000000000'||k)::uuid $$;
create function pg_temp.changes(board uuid, key text, acts jsonb, did jsonb default '{}', more jsonb default '{}') returns jsonb language sql as $$
 select pg_temp.asks('whiteboard_apply',jsonb_build_object('b',board,'key',key,'turn','a-sub-agents-turn','read',pg_temp.seq(board),'acts',acts,'did',did),more) $$;
create function pg_temp.adds(board uuid, k int, key text, more jsonb default '{}') returns jsonb language sql as $$
 select pg_temp.changes(board,key,jsonb_build_array(jsonb_build_object('op','put','id',pg_temp.n(k),'kind','topic','parent',(select root_id from public.whiteboards where id=board),'rank',k,'data','{"title":"Evidence"}'::jsonb)),jsonb_build_object('added',jsonb_build_array(pg_temp.n(k))),more) $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.act_as(1);
select set_config('test.private',public.whiteboard_make(pg_temp.c())::text,true), set_config('test.other',public.whiteboard_make(pg_temp.c())::text,true), set_config('test.shared',public.whiteboard_make(pg_temp.c())::text,true);
update public.whiteboards set title='Secret plan' where id=pg_temp.board('private');
select public.whiteboard_share(pg_temp.board('shared'),true);
select pg_temp.act_as(3);
select set_config('test.theirs',public.whiteboard_make(pg_temp.c())::text,true);
select pg_temp.act_as(null);

-- No permission: as before.
select throws_ok($$select pg_temp.reads(pg_temp.board('private'))$$,'P0002','whiteboardNotFound','with no permission a Routine reads no private board');
select lives_ok($$select pg_temp.adds(pg_temp.board('shared'),9,'before-01')$$,'and changes a shared one, as it did');
select is(jsonb_array_length(pg_temp.asks('whiteboard_list')),1,'and is told of the shared one alone');
select is(pg_temp.asks('whiteboard_permissions'),'{"boards":[],"closed":0}'::jsonb,'and of no permission');

-- Who may write one.
select ok(not has_table_privilege(r,t,p),r||' has no '||p||' on '||t) from unnest(array['authenticated','service_role']) r, unnest(array['public.standing_permissions','public.standing_permission_routines']) t, unnest(array['select','insert']) p;
select ok(not has_function_privilege('service_role',f,'execute') and not has_function_privilege('anon',f,'execute') and has_function_privilege('authenticated',f,'execute'),'the Company key runs none of '||f)
 from unnest(array['public.give_whiteboard_permission(uuid,uuid,uuid,boolean,text,jsonb)','public.allow_routine_again(uuid,uuid,text,text)','public.take_back_permission(uuid,uuid)']) f;
set local role authenticated;
select pg_temp.act_as(n) from (values (2)) as who(n);
select throws_ok($$select pg_temp.give(pg_temp.board('shared'))$$,'42501','permissionNotAllowed','a Manager gives none');
select pg_temp.act_as(3);
select throws_ok($$select pg_temp.give(pg_temp.board('theirs'))$$,'42501','permissionNotAllowed','a Contributor gives none, of their own board either');
select pg_temp.act_as(4);
select throws_ok($$select pg_temp.give(pg_temp.board('shared'))$$,'42501','permissionNotAllowed','a Viewer gives none');
select pg_temp.act_as(1,'c5427000-0000-4000-8000-000000000001');
select throws_ok($$select pg_temp.give(pg_temp.board('shared'))$$,'42501','permissionNotAllowed','an Outside assistant in an Administrator''s name gives none');
select pg_temp.act_as(1);
select set_config('gtmworks.whiteboard_agent',pg_temp.nora()::text,true);
select throws_ok($$select pg_temp.give(pg_temp.board('shared'))$$,'42501','permissionNotAllowed','nor an Agent in one''s');
select set_config('gtmworks.whiteboard_agent','',true);
select throws_ok($$select pg_temp.give(pg_temp.board('theirs'))$$,'P0002','permissionNoBoard','an Administrator gives no board they may not read');
select throws_ok($$select pg_temp.give(pg_temp.board('private'),agent=>'a5427000-0000-4000-8000-000000000003')$$,'P0002','permissionNoAgent','nor one to an Agent with no profile of its own');
select throws_ok($$select pg_temp.give(pg_temp.board('private'),routines=>'[]')$$,'22023','permissionInvalid','nor one to no Routine');
select set_config('test.p',pg_temp.give(pg_temp.board('private'),true,'  Look each Sunday ')::text,true);
select throws_ok($$select pg_temp.give(pg_temp.board('private'))$$,'55000','permissionThere','one board is given to an Agent once');
select is((select jsonb_build_array(p->'mine',p->'title',p->'words',p->'writes',p->'routines'->0->'id') from jsonb_array_elements(public.agent_whiteboard_permissions(pg_temp.c(),pg_temp.nora())) p),'[true,"Secret plan","Look each Sunday",true,"aaaaaa"]'::jsonb,'its row for who gave it');
select is((select jsonb_agg(b->>'id') from jsonb_array_elements(public.permission_choices(pg_temp.c(),pg_temp.nora())->'boards') b where b->>'id' in (current_setting('test.private'),current_setting('test.other'),current_setting('test.shared'),current_setting('test.theirs'))) @> jsonb_build_array(current_setting('test.other'),current_setting('test.shared')),true,'the boards left to give');
select is((select count(*)::int from jsonb_array_elements(public.permission_choices(pg_temp.c(),pg_temp.nora())->'boards') b where b->>'id' in (current_setting('test.private'),current_setting('test.theirs'))),0,'are none given already, and none of another member''s');
select is(public.permission_choices(pg_temp.c(),pg_temp.nora())->'readers',(select jsonb_agg(name order by id<>pg_temp.person(1),name) from public.people where id in (pg_temp.person(1),pg_temp.person(2),pg_temp.person(4))),'and who reads what its Routines did: who sees the Agent');
select pg_temp.act_as(4);
select is((select jsonb_build_array(p->'mine',p->'title',p->'board',p->'words') from jsonb_array_elements(public.agent_whiteboard_permissions(pg_temp.c(),pg_temp.nora())) p),'[false,null,null,null]'::jsonb,'another reader of the Agent is told neither the private board''s name nor the words');
select throws_ok($$select public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid)$$,'42501','permissionNotAllowed','a Viewer takes none back');
select throws_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('x'))$$,'42501','permissionNotAllowed','and allows none again');
select pg_temp.act_as(2);
select throws_ok($$select public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid)$$,'42501','permissionNotAllowed','nor does a Manager');
select throws_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('x'))$$,'42501','permissionNotAllowed','who allows none again either');
select pg_temp.act_as(3);
select throws_ok($$select public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid)$$,'42501','permissionNotAllowed','nor does a Contributor');
select throws_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('x'))$$,'42501','permissionNotAllowed','who allows none again either');
select pg_temp.act_as(1); select set_config('gtmworks.whiteboard_agent',pg_temp.nora()::text,true);
select throws_ok($$select public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid)$$,'42501','permissionNotAllowed','nor does an Agent in an Administrator''s name');
select throws_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('x'))$$,'42501','permissionNotAllowed','which allows none again either');
select set_config('gtmworks.whiteboard_agent','',true);
select pg_temp.act_as(3);
select throws_ok($$select public.agent_whiteboard_permissions(pg_temp.c(),pg_temp.nora())$$,'42501','permissionNotAllowed','who does not see the Agent sees none of it');
reset role; select pg_temp.act_as(null);

-- In the Routine that was picked, and nowhere else.
select is(pg_temp.reads(pg_temp.board('private'))->'board'->>'title','Secret plan','the picked Routine reads the board');
select is((select jsonb_agg(l->>'id' order by l->>'id') from jsonb_array_elements(pg_temp.asks('whiteboard_list')) l),(select jsonb_agg(x order by x) from unnest(array[current_setting('test.private'),current_setting('test.shared')]) x),'and finds it in its list, with none of the giver''s other boards');
select is((select l->'permission' from jsonb_array_elements(pg_temp.asks('whiteboard_permissions')->'boards') l),'{"words":"Look each Sunday","writes":true}'::jsonb,'with what was allowed and the Administrator''s words');
select is(pg_temp.asks('whiteboard_who',more=>jsonb_build_object('board',pg_temp.board('private')))->>'person',pg_temp.person(1)::text,'the board''s work is read as the giver');
select is(pg_temp.asks('whiteboard_who')->>'person',null,'and what is asked of no board is nobody''s');
select throws_ok($$select pg_temp.reads(pg_temp.board('other'))$$,'P0002','whiteboardNotFound','another private board of the giver is closed');
select throws_ok($$select pg_temp.reads(pg_temp.board('private'),jsonb_build_object('routine','bbbbbb'))$$,'P0002','whiteboardNotFound','a Routine that was not picked has none of it');
select throws_ok($$select pg_temp.reads(pg_temp.board('private'),'{"routine":null}')$$,'P0002','whiteboardNotFound','nor a Task, a webhook''s Run or a Turn nobody began');
select throws_ok($$select pg_temp.reads(pg_temp.board('private'),'{"profile":"ag-a5427000000040008000000000000002"}')$$,'P0002','whiteboardNotFound','nor another Agent''s Routine of the same id');
select throws_ok($$select pg_temp.reads(pg_temp.board('private'),jsonb_build_object('person',pg_temp.person(3)))$$,'P0002','whiteboardNotFound','nor a message a person wrote, whatever is said beside it');
select throws_ok($$select pg_temp.asks('whiteboard_make','{"key":"make-5427","turn":"t"}','{"mixed":true}')$$,'42501','whiteboardNotAsked','it makes no board by it');

-- What it does there.
select is(jsonb_array_length(pg_temp.adds(pg_temp.board('private'),1,'change-01')->'items'),2,'it adds');
select is((select array_agg(distinct turn) from public.whiteboard_agent_changes where board_id=pg_temp.board('private')),array['run-1'],'its Run and its sub-agents are one turn, which one press takes back');
select throws_ok($$select pg_temp.changes(pg_temp.board('private'),'change-02',jsonb_build_array(jsonb_build_object('op','remove','ids',jsonb_build_array(pg_temp.n(1)))))$$,'42501','whiteboardPermissionActs','it deletes nothing');
select throws_ok($$select pg_temp.changes(pg_temp.board('private'),'change-02','[{"op":"board","set":{"title":"Mine"}}]')$$,'42501','whiteboardPermissionActs','renames nothing');
select throws_ok($$select pg_temp.asks('whiteboard_archive',jsonb_build_object('b',pg_temp.board('private'),'key','change-02.archived','turn','t'))$$,'42501','whiteboardPermissionActs','and archives nothing');
select throws_ok($$select pg_temp.asks('whiteboard_mark',jsonb_build_object('b',pg_temp.board('private')))$$,'22023','whiteboardInvalid','no call agrees to a node, keeps one or stops one');
select pg_temp.changes(pg_temp.board('private'),'change-03',jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"data":{"title":"Found"}}'::jsonb)),jsonb_build_object('edited',jsonb_build_array(pg_temp.n(1)),'joined',jsonb_build_array(pg_temp.n(1))));
select pg_temp.changes(pg_temp.board('private'),'change-04',jsonb_build_array(jsonb_build_object('op','patch','id',pg_temp.n(1),'set','{"rank":4}'::jsonb)),jsonb_build_object('edited',jsonb_build_array(pg_temp.n(1)),'moved',jsonb_build_array(pg_temp.n(1))));
select isnt((select last_used_at from public.standing_permissions where id=current_setting('test.p')::uuid),null,'when it was last used is kept');

-- What is told.
select is((select jsonb_agg(jsonb_build_array(kind,reason,names,person_id)) from public.company_alerts where person_id is not null),jsonb_build_array(jsonb_build_array('permission_used','used','["Nora","Weekly look"]'::jsonb,pg_temp.person(1))),'three changes of one Run tell the giver once, with no word of the board');
update public.members set role='owner' where company_id=pg_temp.c() and person_id=pg_temp.person(5);
set local role authenticated; select pg_temp.act_as(5);
select is((select count(*)::int from public.administrator_alerts(pg_temp.c()) where kind like 'permission%'),0,'another Administrator is not told');
select pg_temp.act_as(1);
select is((select count(*)::int from public.administrator_alerts(pg_temp.c()) where kind='permission_used'),1,'who gave it is');
select public.handle_administrator_alert(pg_temp.c(),(select id from public.administrator_alerts(pg_temp.c()) where kind='permission_used'));
select is((select count(*)::int from public.administrator_alerts(pg_temp.c()) where kind='permission_used'),0,'and puts it away');
reset role; select pg_temp.act_as(null);
select is((select count(*)::int from public.company_log where action='agent_permission_used'),0,'while the Run goes the Activity log waits');
select pg_temp.asks('whiteboard_run_ended'), pg_temp.asks('whiteboard_run_ended');
select is((select jsonb_agg(jsonb_build_array(actor_kind,actor_id,details->'routine',details->'standing'->'writes',details->'standing'->'given_by'=to_jsonb((select name from public.people where id=pg_temp.person(1))),details->'did')) from public.company_log where action='agent_permission_used'),
 jsonb_build_array(jsonb_build_array('agent',pg_temp.nora(),'Weekly look',true,true,'{"added":1,"edited":1,"moved":1,"joined":1}'::jsonb)),'once over it is one line: the Agent, the Routine, the permission, and how many nodes');
select ok(not exists(select 1 from public.company_log where action like 'agent_permission_%' and details::text ~ 'Secret|Evidence|Found|Sunday'),'with no word of the board nor of the permission');
select pg_temp.reads(pg_temp.board('private'),'{"sessions":["run-quiet"]}');
update public.standing_permission_runs set last_at=now()-interval '25 hours' where run='run-quiet';
select public.standing_permission_lines(), public.standing_permission_lines();
select is((select jsonb_agg(details->'did'->'added') from public.company_log where action='agent_permission_used'),'[1,0]'::jsonb,'a Run whose end was never told has its line a day later, once');

-- Changed since it was allowed.
select is(pg_temp.reads(pg_temp.board('private'),jsonb_build_object('now',pg_temp.print('changed'))),'{"refused":"whiteboardRoutineChanged"}'::jsonb,'a Routine that changed is refused');
select is(pg_temp.reads(pg_temp.board('private'),jsonb_build_object('print',pg_temp.print('changed'))),'{"refused":"whiteboardRoutineChanged"}'::jsonb,'also when it was put back while its Run went');
select is(pg_temp.reads(pg_temp.board('private'),'{"now":null}'),'{"refused":"whiteboardRoutineUnread"}'::jsonb,'and one the Engine cannot say what it runs');
select is(pg_temp.asks('whiteboard_permissions',more=>jsonb_build_object('now',pg_temp.print('changed')))->'closed','1'::jsonb,'its Run is told that a permission is closed, and not of which board');
select is((select count(*)::int from public.company_alerts where kind='permission_changed'),1,'the giver is told of the change once');
select is((select count(*)::int from public.company_alerts where kind='permission_changed' and ended_at is null and person_id=pg_temp.person(1)),1,'and it stays until it is settled');
set local role authenticated; select pg_temp.act_as(5);
select throws_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('changed'))$$,'42501','permissionNotAllowed','another Administrator does not allow it again, for it acts by the giver''s right');
select pg_temp.act_as(1);
select lives_ok($$select public.allow_routine_again(pg_temp.c(),current_setting('test.p')::uuid,'aaaaaa',pg_temp.print('changed'))$$,'the giver does');
reset role; select pg_temp.act_as(null);
select is((select count(*)::int from public.company_alerts where kind='permission_changed' and ended_at is null),0,'which settles it');
select is(pg_temp.reads(pg_temp.board('private'),jsonb_build_object('now',pg_temp.print('changed'),'print',pg_temp.print('changed')))->'board'->>'title','Secret plan','and the Routine as it is now has the board');

-- Taken back, in the middle of a Run.
set local role authenticated; select pg_temp.act_as(5);
select is(public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid),true,'any Administrator takes one back');
select is(public.take_back_permission(pg_temp.c(),current_setting('test.p')::uuid),false,'once');
reset role; select pg_temp.act_as(null);
select throws_ok($$select pg_temp.reads(pg_temp.board('private'),jsonb_build_object('now',pg_temp.print('changed'),'print',pg_temp.print('changed')))$$,'P0002','whiteboardNotFound','the next call of the same Run is refused');
select is((select jsonb_agg(details->'did'->'added' order by id) from public.company_log where action='agent_permission_used'),'[1,0]'::jsonb,'a Run already written down is not written again');

-- Read alone, on a shared board: that is what the Routine may do there.
select pg_temp.act_as(5); select set_config('test.read',pg_temp.give(pg_temp.board('shared'),false,routines=>pg_temp.picked('aaaaaa','cccccc'))::text,true); select pg_temp.act_as(null);
select is(pg_temp.reads(pg_temp.board('shared'),'{"sessions":["run-2"]}')->'board'->'edits','false'::jsonb,'a permission to read says the board may not be changed');
select throws_ok($$select pg_temp.adds(pg_temp.board('shared'),2,'change-05')$$,'42501','whiteboardPermissionReads','and it is not');
select lives_ok($$select pg_temp.adds(pg_temp.board('shared'),2,'change-05','{"routine":"bbbbbb"}')$$,'while the Agent''s other Routines do as they did');
-- The giver stops being an Administrator.
update public.members set role='contributor' where company_id=pg_temp.c() and person_id=pg_temp.person(5);
select is((select count(*)::int from public.standing_permissions where given_by=pg_temp.person(5)),0,'a giver who is an Administrator no more has given nothing');
select is((select count(*)::int from public.company_log where action='agent_permission_used' and details->'did'->>'added'='0'),2,'and the Run that went has its line');
-- A board its maker takes back from everybody, given by somebody else.
select pg_temp.act_as(3); select public.whiteboard_share(pg_temp.board('theirs'),true);
select pg_temp.act_as(1); select pg_temp.give(pg_temp.board('theirs')); select pg_temp.act_as(null);
select is(pg_temp.reads(pg_temp.board('theirs'),'{"sessions":["run-3"]}')->'board'->'edits','true'::jsonb,'a member''s shared board is given');
select pg_temp.act_as(3); select public.whiteboard_share(pg_temp.board('theirs'),false); select public.whiteboard_share(pg_temp.board('theirs'),true); select pg_temp.act_as(null);
select is((select count(*)::int from public.standing_permissions where board_id=pg_temp.board('theirs')),0,'made private by them it is given no more, and sharing it again brings nothing back');
select pg_temp.act_as(3); select public.whiteboard_share(pg_temp.board('theirs'),false); select pg_temp.act_as(null);
-- The board goes, and the Agent.
select pg_temp.act_as(1); select pg_temp.give(pg_temp.board('other')); select pg_temp.act_as(null);
select pg_temp.adds(pg_temp.board('other'),3,'change-06');
select pg_temp.act_as(1); select public.whiteboard_archive(pg_temp.board('other'),true), public.whiteboard_delete(pg_temp.board('other')); select pg_temp.act_as(null);
select is((select count(*)::int from public.standing_permissions),0,'a board deleted takes its permission with it');
select is((select count(*)::int from public.company_alerts where person_id is not null and ended_at is null),0,'and its alert');
select pg_temp.act_as(1); select pg_temp.give(pg_temp.board('private')); select pg_temp.act_as(null);
select pg_temp.reads(pg_temp.board('private'));
delete from public.hermes_agents where id=pg_temp.nora();
select is((select count(*)::int from public.standing_permissions),0,'and so does an Agent removed');
select is((select jsonb_build_array(actor_name,details->'agent_name') from public.company_log where action='agent_permission_used' order by id desc limit 1),'["Nora","Nora"]'::jsonb,'whose last Run is written down with its name');
select * from finish();
rollback;
