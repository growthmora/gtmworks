begin;
create extension if not exists pgtap with schema extensions;
select plan(59);
-- #5561 (ADR 0107): a question an Outside assistant leaves waits on the person who signed it in, in the one list with the Agents'; the
-- assistant that asked reads the answer and no other does; no assistant answers one; revoking the assistant closes what still waits.
insert into auth.oauth_clients(id,client_secret_hash,registration_type,redirect_uris,grant_types,client_name,token_endpoint_auth_method) values
 ('c5561000-0000-4000-8000-000000000001','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Claude','none'),
 ('c5561000-0000-4000-8000-000000000002','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Hermes','none');
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values
 ('e5561000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','c5561000-0000-4000-8000-000000000001','email',now()-interval '1 day'),
 ('e5561000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003','c5561000-0000-4000-8000-000000000002','email',now()-interval '1 day'),
 ('e5561000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000002','c5561000-0000-4000-8000-000000000001','email',now()-interval '1 day'),
 ('e5561000-0000-4000-8000-000000000004','20000000-0000-0000-0000-000000000004','c5561000-0000-4000-8000-000000000001','email',now()-interval '1 day');
create function pg_temp.act_as(n int, client int default null) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_strip_nulls(jsonb_build_object('aal','aal1','client_id','c5561000-0000-4000-8000-00000000000'||client))::text,true),set_config('request.jwt.claim.sub','20000000-0000-0000-0000-00000000000'||n,true) $$;
create function pg_temp.words(more jsonb default '{}') returns jsonb language sql as $$
 select '{"key":"one","question":"Which price do we print?","facts":["The old one ends on Sunday."],"answers":["The new one","The old one"],"pick":"The new one","reason":"because the menu is out next week"}'::jsonb||more $$;
-- The assistant `client` of the person `n` calls its door.
create function pg_temp.assistant(n int, client int, call text, args jsonb default '{}', c uuid default '10000000-0000-0000-0000-000000000001') returns jsonb language plpgsql as $$ declare got jsonb; begin
 perform pg_temp.act_as(n,client); set local role authenticated; got := public.outside_assistant_question(c,call,args); reset role; return got; end $$;
create function pg_temp.leave(key text, n int default 3, client int default 1, more jsonb default '{}') returns bigint language sql as $$ select (pg_temp.assistant(n,client,'leave',pg_temp.words(jsonb_build_object('key',key)||more))->>'id')::bigint $$;
create function pg_temp.inbox(n int) returns bigint[] language plpgsql as $$ declare got bigint[]; begin perform pg_temp.act_as(n); set local role authenticated;
 select coalesce(array_agg(w.id order by w.id),'{}') into got from public.waiting_list('10000000-0000-0000-0000-000000000001') w where w.kind='agent_question'; reset role; return got; end $$;
create function pg_temp.answer(n int, q bigint, read int, said text, client int default null) returns jsonb language plpgsql as $$ declare got jsonb; begin
 perform pg_temp.act_as(n,client); set local role authenticated; got := public.answer_agent_question(q,read,said,gen_random_uuid()); reset role; return got; end $$;
create function pg_temp.done(n int, q bigint) returns jsonb language plpgsql as $$ declare got jsonb; begin perform pg_temp.act_as(n); set local role authenticated;
 select d into got from jsonb_array_elements(public.agent_questions_done('10000000-0000-0000-0000-000000000001')) d where (d->>'id')::bigint=q; reset role; return got; end $$;
create function pg_temp.keep(name text, id bigint) returns void language sql as $$ select set_config('test.'||name,id::text,true) $$;
create function pg_temp.q(name text) returns bigint language sql as $$ select current_setting('test.'||name)::bigint $$;

-- Whose it is.
select pg_temp.keep('one',pg_temp.leave('one'));
select is(pg_temp.inbox(3),array[pg_temp.q('one')],'a question an assistant leaves waits on the person who signed it in');
select is(pg_temp.inbox(1),'{}'::bigint[],'and on no Administrator'); select is(pg_temp.inbox(2),'{}'::bigint[],'nor on another person who signed in the same assistant');
select pg_temp.act_as(3);
select is((select w.asked_by from public.agent_questions_waiting('10000000-0000-0000-0000-000000000001') w),'Claude','the list names the assistant');
select is((select w.card-'id'-'asked_at' from public.agent_questions_waiting('10000000-0000-0000-0000-000000000001') w),
 '{"version":1,"assistant":"Claude","question":"Which price do we print?","facts":["The old one ends on Sunday."],"answers":["The new one","The old one"],"pick":"The new one","reason":"because the menu is out next week","state":"open"}'::jsonb,'and its card is whole, with no Agent and no chat');
select is(pg_temp.leave('one'),pg_temp.q('one'),'the same id asked twice leaves one'); select is(pg_temp.leave('one',3,1,'{"question":"Else?"}'),pg_temp.q('one'),'with other words too');
select is((select count(*)::int from public.agent_questions),1,'and one row'); select is((select question from public.agent_questions),'Which price do we print?','whose words stay');
select isnt(pg_temp.leave('one',3,2),pg_temp.q('one'),'another assistant''s same id is its own question'); select isnt(pg_temp.leave('one',2,1),pg_temp.q('one'),'and another person''s');
select is(pg_temp.leave('one',3,1) = any(pg_temp.inbox(2)),false,'which stands in their Inbox alone');
delete from public.agent_questions where id<>pg_temp.q('one');

-- Who may ask.
select throws_ok($$select pg_temp.assistant(3,null,'leave',pg_temp.words())$$,'42501','outsideAssistantRequired','a browser''s sign-in leaves none');
select throws_ok($$select pg_temp.assistant(1,1,'leave',pg_temp.words())$$,'42501','outsideAssistantRequired','nor an assistant its person did not agree to');
select throws_ok($$select pg_temp.assistant(3,1,'leave',pg_temp.words(),'10000000-0000-0000-0000-000000000003')$$,'42501','questionNotMember','nor in a Company its person is not in');
select throws_ok($$select pg_temp.assistant(3,1,'list','{}','10000000-0000-0000-0000-000000000003')$$,'42501','questionNotMember','where it lists none either');
select throws_ok($$select pg_temp.assistant(3,1,'leave',pg_temp.words('{"key":""}'))$$,'22023','questionInvalid','a question with no id is refused');
select throws_ok($$select pg_temp.leave('past',3,1,jsonb_build_object('closes_on',current_date-2,'closes_at',now()-interval '1 day'))$$,'22023','questionDayPassed','and one whose day passed');
select throws_ok($$select pg_temp.leave('five',3,1,'{"answers":["The new one","b","c","d","e"]}')$$,'23514',null,'and one that is no question a card holds');

-- No assistant answers.
select throws_ok($$select pg_temp.answer(3,pg_temp.q('one'),1,'The new one',1)$$,'42501','questionNotAnAssistants','the assistant that asked does not answer for its person');
select throws_ok($$select pg_temp.answer(3,pg_temp.q('one'),1,'The new one',2)$$,'42501','questionNotAnAssistants','nor another one of theirs');
select pg_temp.act_as(3,1); select throws_ok(format('select public.put_off_agent_question(%s,now()+interval ''1 day'')',pg_temp.q('one')),'42501','questionNotAnAssistants','and it puts none off');
select pg_temp.act_as(3); select lives_ok(format('select public.put_off_agent_question(%s,now()+interval ''1 second'')',pg_temp.q('one')),'which its person may'); update public.agent_questions set snoozed_until=null;
select throws_ok($$select pg_temp.assistant(3,1,'answered',jsonb_build_object('id',pg_temp.q('one'),'answer','The new one'))$$,'22023','questionInvalid','and its own door has no call for it');
select is((select state from public.agent_questions),'open','it still waits');

-- Written anew.
select throws_ok($$select pg_temp.assistant(3,2,'change',pg_temp.words(jsonb_build_object('id',pg_temp.q('one'),'changed','x')))$$,'P0002','questionNotFound','another assistant changes none of its words');
select is(pg_temp.assistant(3,1,'change',pg_temp.words(jsonb_build_object('id',pg_temp.q('one'),'changed','x')))->>'version','1','the same words are no change');
select is(pg_temp.assistant(3,1,'change',pg_temp.words(jsonb_build_object('id',pg_temp.q('one'),'question','Which price from May?','changed','It is about May.')))->>'version','2','its own assistant writes it anew');
select is(pg_temp.answer(3,pg_temp.q('one'),1,'The new one')->>'state','changed','an answer to the old words is refused');
select is(pg_temp.answer(3,pg_temp.q('one'),1,'The new one')->'question'->>'question','Which price from May?','with the new ones');

-- Answered, and read back.
select throws_ok($$select pg_temp.answer(1,pg_temp.q('one'),2,'The new one')$$,'P0002','questionNotFound','an Administrator does not answer for its person');
select is(pg_temp.answer(3,pg_temp.q('one'),2,' The new one ')->>'state','kept','the person''s answer is kept with it');
select is(pg_temp.answer(3,pg_temp.q('one'),2,'The old one')->>'state','over','and a second one does nothing');
select is(pg_temp.inbox(3),'{}'::bigint[],'it leaves the list'); select is(pg_temp.done(3,pg_temp.q('one'))->>'answer','The new one','and Done has it');
select is((select jsonb_build_array(l->'state',l->'answer',l?'ended_at') from jsonb_array_elements(pg_temp.assistant(3,1,'list')) l),'["answered","The new one",true]'::jsonb,'the assistant that asked reads the answer and when it was given');
select is(pg_temp.assistant(3,2,'list'),'[]'::jsonb,'another assistant of the same person reads none of it'); select is(pg_temp.assistant(2,1,'list'),'[]'::jsonb,'nor the same assistant for another person');
select is(pg_temp.assistant(3,1,'withdraw',jsonb_build_object('id',pg_temp.q('one'),'why','x'))->>'over','true','one that ended is not withdrawn');

-- A Viewer: nothing is sent in the Company, so they are asked and answer.
select pg_temp.keep('viewer',pg_temp.leave('viewer',4)); select is(pg_temp.answer(4,pg_temp.q('viewer'),1,'The old one')->>'state','kept','a Viewer answers their own assistant');

-- The Agents are told nothing of it, and no chat shows it.
select pg_temp.keep('two',pg_temp.leave('two')); select pg_temp.keep('gone',pg_temp.leave('gone'));
delete from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and (is_default or profile='co-10000000000000000000000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('a5561000-0000-4000-8000-000000000009','10000000-0000-0000-0000-000000000001','e5561000-0000-4000-8000-000000000009','Mona',true,'co-10000000000000000000000000000001');
select is(public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"co-10000000000000000000000000000001","person":"20000000-0000-0000-0000-000000000003"}','begun','{"turn":"t"}'),'{"open":[],"more":0,"elsewhere":0,"closed":[]}'::jsonb,'the main Agent is not told of it');
select pg_temp.act_as(1);
select is(public.agent_questions_in_chat('10000000-0000-0000-0000-000000000001',array[pg_temp.q('two')]),'[]'::jsonb,'an Administrator who asks for it by its number reads nothing');

-- Withdrawn, and the Activity log.
select is(pg_temp.assistant(3,1,'withdraw',jsonb_build_object('id',pg_temp.q('gone'),'why','The menu was cancelled.'))->>'state','withdrawn','the assistant withdraws its own'); select is(pg_temp.done(3,pg_temp.q('gone'))->>'why','The menu was cancelled.','which says why in Done');
select results_eq($$select action,via,actor_id,(details->>'question')::bigint from public.company_log where action like 'assistant\_question\_%' and (details->>'question')::bigint in (pg_temp.q('one'),pg_temp.q('gone')) order by id$$,
 $$values ('assistant_question_left','Claude','20000000-0000-0000-0000-000000000003'::uuid,pg_temp.q('one')),('assistant_question_changed','Claude','20000000-0000-0000-0000-000000000003'::uuid,pg_temp.q('one')),
  ('assistant_question_left','Claude','20000000-0000-0000-0000-000000000003'::uuid,pg_temp.q('gone')),('assistant_question_withdrawn','Claude','20000000-0000-0000-0000-000000000003'::uuid,pg_temp.q('gone'))$$,'the Activity log names the assistant on each it left, changed and withdrew, once');
select is((select count(*)::int from public.company_log where action like 'assistant\_question\_%' and details::text ~ 'price|menu'),0,'and holds none of the words');

-- Its person or an Administrator ends the assistant.
select pg_temp.keep('hermes',pg_temp.leave('hermes',3,2)); select pg_temp.keep('others',pg_temp.leave('others',2,1));
select pg_temp.act_as(3); select public.forget_outside_assistant('c5561000-0000-4000-8000-000000000001');
select is((select state from public.agent_questions where id=pg_temp.q('two')),'open','while the grant stands nothing closes');
update auth.oauth_consents set revoked_at=now() where id='e5561000-0000-4000-8000-000000000001';
select is(pg_temp.inbox(3),array[pg_temp.q('hermes')],'a question of an assistant that was revoked waits no more, and another assistant''s still does');
select is((select jsonb_build_array(d->'state',d->'revoked') from pg_temp.done(3,pg_temp.q('two')) d),'["closed",true]'::jsonb,'and says so'); select is(pg_temp.answer(3,pg_temp.q('two'),1,'The new one')->>'state','over','it takes no answer');
select pg_temp.act_as(3,2); select throws_ok($$select public.forget_outside_assistant('c5561000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantNotAllowed','an assistant ends none');
select pg_temp.act_as(3); select public.forget_outside_assistant('c5561000-0000-4000-8000-000000000001');
update auth.oauth_consents set revoked_at=null,granted_at=now() where id='e5561000-0000-4000-8000-000000000001';
select is(pg_temp.inbox(3),array[pg_temp.q('hermes')],'signed in again, it does not bring them back');
select is((select jsonb_build_array(l->'state',l->'revoked') from jsonb_array_elements(pg_temp.assistant(3,1,'list')) l where (l->>'id')::bigint=pg_temp.q('two')),'["closed",true]'::jsonb,'and reads that they closed');
select is(pg_temp.inbox(2),array[pg_temp.q('others')],'another person''s questions from the same assistant wait on');
select pg_temp.act_as(1); select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c5561000-0000-4000-8000-000000000002',(select granted_at from auth.oauth_consents where id='e5561000-0000-4000-8000-000000000002'));
select is((select jsonb_build_array(state,revoked) from public.agent_questions where id=pg_temp.q('hermes')),'["closed",true]'::jsonb,'an Administrator who ends it closes them too');
select is(pg_temp.done(3,pg_temp.q('hermes'))->>'assistant','Hermes','with the assistant''s name');

-- A removed Member.
update public.members set removed_at=now() where person_id='20000000-0000-0000-0000-000000000002' and company_id='10000000-0000-0000-0000-000000000001';
select is(pg_temp.inbox(2),'{}'::bigint[],'a removed Member reads none'); select throws_ok($$select pg_temp.assistant(2,1,'list')$$,'42501','questionNotMember','nor does their assistant');
select throws_ok($$insert into public.agent_questions(company_id,person_id,key,question,answers,pick,reason) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','nobody-asks','x',array['a','b'],'a','x')$$,'23514',null,'a question nobody asked cannot be written');
select * from finish();
rollback;
