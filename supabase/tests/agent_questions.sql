begin;
create extension if not exists pgtap with schema extensions;
select plan(82);
-- #5559 (ADR 0103): a question an Agent leaves for the person whose message its Turn answers waits on that person alone, until it is
-- answered, withdrawn or its day passes; an answer is for the words that were read and goes once; nobody's Turn leaves none.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5559000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','e5559000-0000-4000-8000-000000000001','Nora',false,'nora-asks'),
 ('a5559000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','e5559000-0000-4000-8000-000000000002','Ads',false,'ads-asks'),
 ('a5559000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000003','e5559000-0000-4000-8000-000000000003','Rami',false,'rami-asks');
delete from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and (is_default or profile='co-10000000000000000000000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5559000-0000-4000-8000-000000000009','10000000-0000-0000-0000-000000000001','e5559000-0000-4000-8000-000000000009','Mona',true,'co-10000000000000000000000000000001');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5559000-0000-4000-8000-000000000001'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5559000-0000-4000-8000-000000000002'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a5559000-0000-4000-8000-000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c5559000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5559000-0000-4000-8000-000000000001','Nora','nora-3'),
 ('c5559000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5559000-0000-4000-8000-000000000001','Nora','nora-3-again'),
 ('c5559000-0000-4000-8000-000000000009','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5559000-0000-4000-8000-000000000009','Mona','mona-3');
create function pg_temp.act_as(n int) returns void language sql as $$
 select set_config('request.jwt.claims','{"aal":"aal1"}',true),set_config('request.jwt.claim.sub',coalesce('20000000-0000-0000-0000-00000000000'||n,''),true) $$;
-- An Agent in the Turn that answers a message of the Conversation `chat`, or of a Team chat's writer when it is a number.
create function pg_temp.agent(profile text, chat text, call text, args jsonb default '{}') returns jsonb language sql as $$
 select public.agent_question_for_agent(jsonb_build_object('company','10000000-0000-0000-0000-000000000001','profile',profile)
  || case when chat ~ '^\d$' then jsonb_build_object('person','20000000-0000-0000-0000-00000000000'||chat) else jsonb_build_object('sessions',jsonb_build_array('a-later-part',chat),'asked',true) end,call,args) $$;
create function pg_temp.words(key text, more jsonb default '{}') returns jsonb language sql as $$
 select jsonb_build_object('key',key||'-key-00','question','How do you want the 40,000 split?','facts','["Meta: 212 leads, 71 each.","Google: 64 leads, 190 each."]'::jsonb,'answers','["60 / 40","50 / 50"]'::jsonb,
  'pick','60 / 40','reason','because Meta still brings more leads','began',now()-interval '1 minute')||more $$;
create function pg_temp.leave(key text, chat text default 'nora-3', more jsonb default '{}', profile text default 'nora-asks') returns bigint language sql as $$
 select (pg_temp.agent(profile,chat,'leave',pg_temp.words(key,more))->>'id')::bigint $$;
create function pg_temp.inbox(n int) returns bigint[] language plpgsql as $$ declare got bigint[]; begin
 perform pg_temp.act_as(n); set local role authenticated;
 select coalesce(array_agg(w.id order by w.id),'{}') into got from public.waiting_list('10000000-0000-0000-0000-000000000001') w where w.kind='agent_question';
 reset role; return got; end $$;
create function pg_temp.answer(n int, q bigint, read int, said text, send uuid default gen_random_uuid()) returns jsonb language plpgsql as $$ declare got jsonb; begin
 perform pg_temp.act_as(n); set local role authenticated; got := public.answer_agent_question(q,read,said,send); reset role; return got; end $$;
create function pg_temp.done(n int) returns jsonb language plpgsql as $$ declare got jsonb; begin
 perform pg_temp.act_as(n); set local role authenticated; got := public.agent_questions_done('10000000-0000-0000-0000-000000000001'); reset role; return got; end $$;
create function pg_temp.q(name text) returns bigint language sql as $$ select current_setting('test.'||name)::bigint $$;
grant execute on function pg_temp.q(text) to authenticated;
create function pg_temp.keep(name text, id bigint) returns void language sql as $$ select set_config('test.'||name,id::text,true) $$;

-- Whose it is.
select pg_temp.keep('one',pg_temp.leave('one'));
select is(pg_temp.inbox(3),array[pg_temp.q('one')],'a question left in a private Conversation waits on its person');
select is(pg_temp.inbox(1),'{}'::bigint[],'and on no Administrator'); select is(pg_temp.inbox(2),'{}'::bigint[],'and on no other Member');
select pg_temp.act_as(3);
select is((select w.card - 'asked_at' - 'id' from public.agent_questions_waiting('10000000-0000-0000-0000-000000000001') w),
 '{"version":1,"agent":{"id":"a5559000-0000-4000-8000-000000000001","name":"Nora"},"conversation":"c5559000-0000-4000-8000-000000000001","question":"How do you want the 40,000 split?","facts":["Meta: 212 leads, 71 each.","Google: 64 leads, 190 each."],"answers":["60 / 40","50 / 50"],"pick":"60 / 40","reason":"because Meta still brings more leads","state":"open"}'::jsonb,
 'with its question, facts, answers, pick and reason');
select is(pg_temp.leave('one'),pg_temp.q('one'),'the same call sent twice leaves one');
select is((select count(*)::int from public.agent_questions),1,'and one row');
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row,message_uid) values
 ('10000000-0000-0000-0000-000000000001','c5559000-0000-4000-8000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000001',70,'uid-of-1');
select pg_temp.keep('admin',(public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["nora-3"],"asked":true,"row":70,"uid":"uid-of-1"}','leave',pg_temp.words('admin'))->>'id')::bigint);
select is((select person_id::text from public.agent_questions where id=pg_temp.q('admin')),
 '20000000-0000-0000-0000-000000000001','an Administrator who wrote in it is asked themselves, not its person');
delete from public.agent_questions where person_id='20000000-0000-0000-0000-000000000001';
select pg_temp.keep('team',pg_temp.leave('team','2'));
select is(pg_temp.inbox(2),array[pg_temp.q('team')],'in a Team chat it is the writer''s of the message'); select is(pg_temp.inbox(3),array[pg_temp.q('one')],'and nobody else''s who reads that chat');
delete from public.agent_questions where id=pg_temp.q('team');

-- A Turn that is nobody's.
select throws_ok($$select public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["nora-3"],"asked":false}','leave',pg_temp.words('none'))$$,'42501','questionNobody','a Turn nobody''s message began leaves none under a person''s name');
select throws_ok($$select public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["a-routine-run"],"asked":false}','leave',pg_temp.words('none'))$$,'42501','questionNobody','nor a Routine''s Run');
select throws_ok($$select public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["nora-3"],"asked":false,"mixed":true}','leave',pg_temp.words('none'))$$,'42501','questionNobody','nor one two people''s messages are in');
select is(public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["nora-3"],"asked":false}','begun','{"turn":"t"}'),'{}'::jsonb,'and it is told of none');
select throws_ok($$select pg_temp.agent('nobody-here','nora-3','leave',pg_temp.words('none'))$$,'42501','questionNotAnAgent','a profile that is no Agent of the Company asks nobody');
select throws_ok($$select pg_temp.leave('viewer','4')$$,'42501','questionNotMember','a Viewer, who sends no message, is asked nothing');
select throws_ok($$select pg_temp.leave('hidden','2','{}','ads-asks')$$,'42501','questionNotMember','nor a Member the Agent is hidden from');

-- What a question may be.
select throws_ok($$select pg_temp.leave('four-facts','nora-3','{"facts":["a","b","c","d"]}')$$,'23514',null,'three facts at most');
select throws_ok($$select pg_temp.leave('one-answer','nora-3','{"answers":["60 / 40"]}')$$,'23514',null,'two answers at least');
select throws_ok($$select pg_temp.leave('no-pick','nora-3','{"pick":"70 / 30"}')$$,'23514',null,'the pick is one of the answers');
select throws_ok($$select pg_temp.leave('past','nora-3',jsonb_build_object('closes_on',current_date-1,'closes_at',now()-interval '1 hour'))$$,'22023','questionDayPassed','a day that passed is refused');
select is((select array_agg(column_name::text order by column_name) from information_schema.columns where table_schema='public' and table_name='agent_questions' and column_name ~ 'default|otherwise|silence|goes_ahead'),null,'and there is nowhere to write that the work goes ahead without an answer');

-- An answer is for the words that were read, and goes once.
select is(pg_temp.answer(3,pg_temp.q('one'),1,'60 / 40','55590000-0000-4000-8000-000000000001')->>'state','send','an answer to the words as they are is to be sent');
select is(pg_temp.answer(3,pg_temp.q('one'),1,'60 / 40')->>'state','busy','a second press while it is on its way sends nothing');
select throws_ok($$select pg_temp.agent('nora-asks','nora-3','change',pg_temp.words('one',jsonb_build_object('id',pg_temp.q('one'),'question','Else?','changed','x')))$$,'55000','questionAnswering','and the Agent changes no words that are being answered');
select public.agent_question_sent(pg_temp.q('one'),'55590000-0000-4000-8000-000000000001',false);
select is(pg_temp.inbox(3),array[pg_temp.q('one')],'one the chat did not take waits again');
select lives_ok($$select pg_temp.agent('nora-asks','nora-3','change',pg_temp.words('one',jsonb_build_object('id',pg_temp.q('one'),'question','How do you want the 20,000 split?','changed','It now asks about two weeks, not a month.')))$$,'the Agent writes it anew');
select is(pg_temp.inbox(3),array[pg_temp.q('one')],'it is the same question');
select is(pg_temp.answer(3,pg_temp.q('one'),1,'60 / 40') #- '{question,asked_at}' #- '{question,id}' #- '{question,agent}' #- '{question,conversation}' #- '{question,facts}' #- '{question,answers}' #- '{question,pick}' #- '{question,reason}',
 '{"state":"changed","question":{"version":2,"question":"How do you want the 20,000 split?","changed":"It now asks about two weeks, not a month.","state":"open"}}'::jsonb,'an answer to the old words is refused with the new ones');
select is((select sending from public.agent_questions where id=pg_temp.q('one')),null,'and nothing is on its way');
select is(pg_temp.agent('nora-asks','nora-3','change',pg_temp.words('one',jsonb_build_object('id',pg_temp.q('one'),'question','How do you want the 20,000 split?','changed','Again.')))->>'version','2','the same words are no change');
select throws_ok($$select pg_temp.answer(1,pg_temp.q('one'),2,'60 / 40')$$,'P0002','questionNotFound','an Administrator does not answer for its person');
select throws_ok($$select pg_temp.answer(3,pg_temp.q('one'),2,'  ')$$,'22023','questionInvalid','no words are no answer');
select is(pg_temp.answer(3,pg_temp.q('one'),2,'60 / 40','55590000-0000-4000-8000-000000000002')->>'state','send','an answer to the new words goes');
select public.agent_question_sent(pg_temp.q('one'),'55590000-0000-4000-8000-000000000009',true);
select is((select state from public.agent_questions where id=pg_temp.q('one')),'open','only the answer that is on its way ends it');
select public.agent_question_sent(pg_temp.q('one'),'55590000-0000-4000-8000-000000000002',true);
select is(pg_temp.answer(3,pg_temp.q('one'),2,'50 / 50')->'question'->>'answer','60 / 40','a press after it does nothing, and tells what was answered');
select is(pg_temp.inbox(3),'{}'::bigint[],'it leaves the list and its count');
select is(pg_temp.done(3)->0->>'answered_in','inbox','and Done says it was answered in the Inbox'); select is(pg_temp.done(1),'[]'::jsonb,'nobody else''s Done has it');
select is(pg_temp.agent('nora-asks','nora-3','withdraw',jsonb_build_object('id',pg_temp.q('one'),'why','x','began',now()))->>'over','true','the Agent is told that it ended');

-- A server that stopped between taking an answer and saying it went.
select pg_temp.keep('lost',pg_temp.leave('lost'));
select pg_temp.answer(3,pg_temp.q('lost'),1,'60 / 40','55590000-0000-4000-8000-000000000003');
update public.agent_questions set sending_since=now()-interval '6 minutes' where id=pg_temp.q('lost');
select is(pg_temp.answer(3,pg_temp.q('lost'),1,'60 / 40')->>'key','55590000-0000-4000-8000-000000000003','the same answer goes again under its own key');
update public.agent_questions set sending_since=now()-interval '6 minutes' where id=pg_temp.q('lost');
select is(pg_temp.answer(3,pg_temp.q('lost'),1,'50 / 50')->>'state','held','and no other answer goes after one that may be in the chat');
select is(pg_temp.answer(3,pg_temp.q('lost'),1,'50 / 50')->'question'->>'held','60 / 40','which the card names');
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row) values ('10000000-0000-0000-0000-000000000001','c5559000-0000-4000-8000-000000000001','55590000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000003',90);
select is(pg_temp.inbox(3),'{}'::bigint[],'one the chat took is answered with nobody pressing again'); select is((select d->>'answer' from jsonb_array_elements(pg_temp.done(3)) d where (d->>'id')::bigint=pg_temp.q('lost')),'60 / 40','and Done has it');
select is(pg_temp.answer(3,pg_temp.q('lost'),1,'50 / 50')->'question'->>'answer','60 / 40','and one the chat took is not sent again');

-- Answered in the chat.
select pg_temp.keep('chat',pg_temp.leave('chat'));
select throws_ok($$select pg_temp.agent('nora-asks','nora-3','answered',jsonb_build_object('id',pg_temp.q('chat'),'answer','60 / 40','began',now()-interval '1 minute'))$$,'55000','questionNotAnswered','the Turn that asked cannot answer it for the person');
select throws_ok($$select pg_temp.agent('nora-asks','2','answered',jsonb_build_object('id',pg_temp.q('chat'),'answer','60 / 40','began',now()+interval '1 second'))$$,'P0002','questionNotFound','nor another person''s message');
select throws_ok($$select pg_temp.agent('ads-asks','3','answered',jsonb_build_object('id',pg_temp.q('chat'),'answer','60 / 40','began',now()+interval '1 second'))$$,'P0002','questionNotFound','nor another Agent');
select is(pg_temp.agent('nora-asks','nora-3-again','answered',jsonb_build_object('id',pg_temp.q('chat'),'answer','half and half','began',now()+interval '1 second'))->>'state','answered','the person''s own message closes it, in another chat with the Agent too');
select is((select jsonb_build_array(d->'answer',d->'answered_in') from jsonb_array_elements(pg_temp.done(3)) d where (d->>'id')::bigint=pg_temp.q('chat')),'["half and half","chat"]'::jsonb,'and Done says it was answered in the chat');
-- One that waited in the queue behind the Turn that asked was sent before anybody could read the question.
select pg_temp.keep('queued',pg_temp.leave('queued'));
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row,message_uid,created_at) values ('10000000-0000-0000-0000-000000000001','c5559000-0000-4000-8000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000003',95,'uid-queued',now()-interval '1 second');
select throws_ok($$select public.agent_question_for_agent('{"company":"10000000-0000-0000-0000-000000000001","profile":"nora-asks","sessions":["nora-3"],"asked":true,"row":95,"uid":"uid-queued"}','answered',jsonb_build_object('id',pg_temp.q('queued'),'answer','yes','began',now()+interval '1 minute'))$$,'55000','questionNotAnswered','a message that was queued before the question was left answers nothing');
select pg_temp.agent('nora-asks','nora-3','withdraw',jsonb_build_object('id',pg_temp.q('queued'),'why','x','began',now()));
-- A Team chat's readers are told nothing of the chats its person has alone.
select pg_temp.keep('shown',pg_temp.leave('shown','3'));
select throws_ok($$select pg_temp.agent('nora-asks','nora-3','change',pg_temp.words('shown',jsonb_build_object('id',pg_temp.q('shown'),'question','Else?','changed','x')))$$,'42501','questionInTeamChat','a private chat''s Turn writes no words into a Team chat');
select pg_temp.agent('nora-asks','nora-3','answered',jsonb_build_object('id',pg_temp.q('shown'),'answer','said in private','began',now()+interval '1 second'));
create function pg_temp.seen(n int, name text) returns jsonb language plpgsql as $$ declare got jsonb; begin perform pg_temp.act_as(n); set local role authenticated; got := public.agent_questions_in_chat('10000000-0000-0000-0000-000000000001',array[pg_temp.q(name)]); reset role; return got->0; end $$;
select is(pg_temp.seen(3,'shown')->>'answer','said in private','the person reads what they said'); select is(pg_temp.seen(2,'shown')->>'state','answered','another reader that it was answered'); select ok(not pg_temp.seen(2,'shown') ? 'answer','and not what was said in the private chat');
select pg_temp.keep('moot',pg_temp.leave('moot'));
select pg_temp.agent('nora-asks','nora-3','withdraw',jsonb_build_object('id',pg_temp.q('moot'),'why','The budget was cut.','began',now()));
select is((select d->>'why' from jsonb_array_elements(pg_temp.done(3)) d where (d->>'id')::bigint=pg_temp.q('moot')),'The budget was cut.','one the Agent withdrew says why');

-- Tomorrow.
select pg_temp.keep('later',pg_temp.leave('later','nora-3',jsonb_build_object('closes_on',current_date+5,'closes_at',now()+interval '5 days')));
create function pg_temp.off(until interval) returns boolean language plpgsql as $$ declare got boolean; begin perform pg_temp.act_as(3); set local role authenticated; got := public.put_off_agent_question(pg_temp.q('later'),now()+until); reset role; return got; end $$;
select throws_ok($$select pg_temp.off('9 days')$$,'22023','questionInvalid','no question is put off for longer than to tomorrow'); select throws_ok($$select pg_temp.off('-1 hour')$$,'22023','questionInvalid','nor to a time that passed');
select ok(pg_temp.off('20 hours'),'a question is put off to the next day');
select is(pg_temp.inbox(3),'{}'::bigint[],'it leaves the list and its count');
update public.agent_questions set snoozed_until=now()-interval '1 second' where id=pg_temp.q('later');
select is(pg_temp.inbox(3),array[pg_temp.q('later')],'and is back when that day comes, with the same words');
update public.agent_questions set closes_at=now()+interval '3 hours' where id=pg_temp.q('later');
select throws_ok($$select pg_temp.off('20 hours')$$,'22023','questionClosesFirst','one that closes before then is not put off');

-- Its day passed.
update public.agent_questions set closes_at=now()-interval '1 second' where id=pg_temp.q('later');
select is(pg_temp.inbox(3),'{}'::bigint[],'a question whose day passed waits no more');
select is((select d->>'state' from jsonb_array_elements(pg_temp.done(3)) d where (d->>'id')::bigint=pg_temp.q('later')),'closed','Done says it closed');
select is(pg_temp.answer(3,pg_temp.q('later'),1,'60 / 40')->>'state','over','and it takes no answer');
select is(jsonb_array_length(pg_temp.agent('nora-asks','2','begun','{"turn":"t0"}')->'closed'),0,'another person''s Turn is told nothing of it');
select is(pg_temp.agent('nora-asks','nora-3-again','begun','{"turn":"t1"}')->'closed'->0->>'id',pg_temp.q('later')::text,'the Agent is told at its next Turn with that person');
select is(jsonb_array_length(pg_temp.agent('nora-asks','nora-3','begun','{"turn":"t2"}')->'closed'),0,'and once');

-- What each Turn is told that it waits for.
select pg_temp.keep('a',pg_temp.leave('a')); select pg_temp.keep('b',pg_temp.leave('b','3','{}','ads-asks'));
create function pg_temp.told(profile text, chat text) returns jsonb language sql as $$ select jsonb_build_array((select jsonb_agg((o->>'id')::bigint order by (o->>'id')::bigint) from jsonb_array_elements(t->'open') o),t->'elsewhere') from pg_temp.agent(profile,chat,'begun','{"turn":"t3"}') t $$;
select is(pg_temp.told('nora-asks','nora-3-again'),jsonb_build_array(jsonb_build_array(pg_temp.q('a')),0),'an Agent is told its own open questions to that person, from another chat too');
select is(pg_temp.told('nora-asks','3'),'[null,1]'::jsonb,'in a Team chat, which others read, only that there is one');
select is(pg_temp.told('ads-asks','3'),jsonb_build_array(jsonb_build_array(pg_temp.q('b')),0),'but for one left there');
select is(pg_temp.told('co-10000000000000000000000000000001','mona-3'),jsonb_build_array(jsonb_build_array(pg_temp.q('a'),pg_temp.q('b')),0),'the main Agent is told every Agent''s');
select is(pg_temp.told('nora-asks','2'),'[null,0]'::jsonb,'and another person''s Turn none');

-- A Viewer, a removed Member, a hidden Agent, a deleted chat, a deleted Agent.
update public.members set role='viewer' where person_id='20000000-0000-0000-0000-000000000003' and company_id='10000000-0000-0000-0000-000000000001';
select is(pg_temp.inbox(3),array[pg_temp.q('a'),pg_temp.q('b')],'a Member made a Viewer still reads their questions'); select throws_ok($$select pg_temp.answer(3,pg_temp.q('a'),1,'60 / 40')$$,'42501','questionReadOnly','and answers none');
update public.members set role='contributor',removed_at=now() where person_id='20000000-0000-0000-0000-000000000003' and company_id='10000000-0000-0000-0000-000000000001';
select is(pg_temp.inbox(3),'{}'::bigint[],'a removed Member reads none'); select throws_ok($$select pg_temp.answer(3,pg_temp.q('a'),1,'60 / 40')$$,'P0002','questionNotFound','and answers none');
update public.members set removed_at=null where person_id='20000000-0000-0000-0000-000000000003' and company_id='10000000-0000-0000-0000-000000000001';
select is(pg_temp.inbox(3),array[pg_temp.q('a'),pg_temp.q('b')],'back in the Company, they are there again');
create function pg_temp.drawn(n int, id bigint) returns jsonb language plpgsql as $$ declare got jsonb; begin perform pg_temp.act_as(n); set local role authenticated; got := public.agent_questions_in_chat('10000000-0000-0000-0000-000000000001',array[id])->0; reset role; return jsonb_build_array(got->'mine',got->'question'); end $$;
select is(pg_temp.drawn(1,pg_temp.q('a')),'[false,"How do you want the 40,000 split?"]'::jsonb,'an Administrator who reads the chat reads its card'); select is(pg_temp.drawn(2,pg_temp.q('a')),'[null,null]'::jsonb,'a Member who does not read it reads nothing of it');
delete from public.conversations where id='c5559000-0000-4000-8000-000000000001';
select is(pg_temp.inbox(3),array[pg_temp.q('b')],'a question goes with the chat it came from'); delete from public.hermes_agents where id='a5559000-0000-4000-8000-000000000002';
select is(pg_temp.inbox(3),'{}'::bigint[],'and with its Agent');
select * from finish();
rollback;
