begin;
create extension if not exists pgtap with schema extensions;
select plan(37);
-- #5084: who mentioned whom in an Agent's Team chat is one row for a message and a person, written by gtmworks's server alone and read
-- by that person alone. PQ Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; Lead is everyone's, Nour the Owner's and the
-- Contributor's; another Company's Member (b5084…) reads nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5084000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f5084000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a5084000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f5084000-0000-0000-0000-000000000002','Nour',false,'co-10000000000000000000000000000001');
insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a5084000-0000-0000-0000-000000000002');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b5084000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-mentions-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b5084000-0000-0000-0000-000000000001','From another Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b5084000-0000-0000-0000-000000000001','owner');
create function pg_temp.person(n int) returns uuid language sql as $$ select ('20000000-0000-0000-0000-00000000000'||n)::uuid $$;
create function pg_temp.told(message bigint, writer int, people int[], agent int default 1, at timestamptz default now(), looking int[] default '{}', company int default 1) returns text language sql as $$
 select string_agg(right(w::text,1),',' order by w) from public.write_team_chat_mentions(('10000000-0000-0000-0000-00000000000'||company)::uuid,('a5084000-0000-0000-0000-00000000000'||agent)::uuid,message,at,pg_temp.person(writer),
  (select array_agg(pg_temp.person(n) order by place) from unnest(people) with ordinality p(n,place)),coalesce((select array_agg(pg_temp.person(n)) from unnest(looking) n),'{}')) w; $$;
create function pg_temp.readers(agent int, company int default 1) returns text language sql as $$
 select string_agg(right(r.person::text,1),',' order by right(r.person::text,1)) from public.team_chat_readers(('10000000-0000-0000-0000-00000000000'||company)::uuid,('a5084000-0000-0000-0000-00000000000'||agent)::uuid) r where r.person in (pg_temp.person(1),pg_temp.person(2),pg_temp.person(3),pg_temp.person(4)); $$;
create function pg_temp.bell() returns text language sql as $$
 select (b->>'unread')||':'||coalesce((select string_agg((n->>'message')||' '||(n->>'agentName')||' '||right(n->>'by',1)||case when (n->>'read')::boolean then ' read' else '' end,', ' order by place) from jsonb_array_elements(b->'mentions') with ordinality m(n,place)),'')
  from public.my_team_chat_mentions('10000000-0000-0000-0000-000000000001') b; $$;
-- Whether this transaction holds the place a mention of the person and their opening of the Agent's chat take one at a time.
create function pg_temp.holds(who uuid, agent int default 1) returns boolean language sql as $$
 select exists(select 1 from pg_catalog.pg_locks l where l.locktype='advisory' and l.pid=pg_backend_pid() and l.granted and l.objsubid=1
  and (l.classid::bigint<<32|l.objid::bigint)=hashtextextended('team_chat_seen:a5084000-0000-0000-0000-00000000000'||agent||':'||who,0)); $$;
create function pg_temp.sign_in(who uuid) returns text language sql as $$ select set_config('request.jwt.claim.sub',who::text,true); $$;
grant execute on all functions in schema pg_temp to service_role, authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

-- Whom a message may mention.
set local role authenticated;
select pg_temp.sign_in(pg_temp.person(3));
select is(pg_temp.readers(1),'1,2,3,4','a Contributor may mention everyone who reads the main Agent''s Team chat, a Viewer and themselves too');
select is(pg_temp.readers(2),'1,3','and of another Agent''s only those who see it');
select is(pg_temp.readers(1,2),null,'nobody under another Company');
select pg_temp.sign_in(pg_temp.person(2));
select is(pg_temp.readers(2),null,'one who does not see the Agent is told of nobody');
select pg_temp.sign_in(pg_temp.person(4));
select is(pg_temp.readers(1),null,'nor is a Viewer, who cannot write');
select pg_temp.sign_in('b5084000-0000-0000-0000-000000000001');
select is(pg_temp.readers(1),null,'nor another Company''s Member');
reset role;

-- The server writes, and is answered with whom to tell.
set local role service_role;
select is(pg_temp.told(70,3,array[1,4,3],1,now()-interval '2 minutes'),'1,4','each person mentioned is told, a Viewer too, and the writer of themselves is not');
select is(pg_temp.told(70,3,array[1,4,3],1,now()-interval '2 minutes'),null,'the same message sent again tells nobody');
select ok(pg_temp.holds(pg_temp.person(1)),'and an opening of the chat by one of them waits until the mention is written');
select is(pg_temp.told(70,3,array[2,1],1,now()-interval '2 minutes'),'2','and one named once more in it only those not told yet');
select is(pg_temp.told(71,1,array[2,3],2),'3','one who may not see the Agent is not told');
select is((select count(*)::int from public.team_chat_mentions where message_id=71),1,'and no row says so');
select is(pg_temp.told(72,1,array[2],1,now(),array[2]),null,'one who has the chat open and visible is not told');
select isnt((select read_at from public.team_chat_mentions where message_id=72),null,'and their line is read already');
select is(pg_temp.told(73,1,array[2],1,now(),'{}',2),null,'nobody is told of an Agent under another Company');
select is(pg_temp.told(74,1,array[2,2]),'2','one named twice is told once');
reset role;
insert into public.team_chat_opens(company_id,person_id,agent_id,opened_at) values ('10000000-0000-0000-0000-000000000001',pg_temp.person(3),'a5084000-0000-0000-0000-000000000001',now());
select is(pg_temp.told(75,1,array[3],1,now()-interval '1 minute'),null,'nor one who opened the chat since it was written');
delete from public.team_chat_opens where person_id=pg_temp.person(3);
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id=pg_temp.person(4);
select is(pg_temp.told(76,1,array[4,3]),'3','nor a Member who left');

-- The bell: a person's own and no one else's.
set local role authenticated;
select pg_temp.sign_in(pg_temp.person(3));
select is(pg_temp.readers(1),'1,2,3','a Member who left is in no list');
select is(pg_temp.bell(),'2:71 Nour 1, 76 Lead 1, 75 Lead 1 read','their lines, newest first, with who and in which Agent''s Team chat, and none for naming themselves');
select results_eq($$select message,place from public.team_chat_mentions_of('10000000-0000-0000-0000-000000000001','a5084000-0000-0000-0000-000000000001',array[70,71,72]::bigint[])$$,$$values (70::bigint,2::smallint)$$,'the chat is told which of a message''s mentions is the reader''s, their own included');
select lives_ok($$select public.mark_team_chat_mentions('10000000-0000-0000-0000-000000000001',true,'a5084000-0000-0000-0000-000000000002',71)$$,'one marked read');
select is(pg_temp.bell(),'1:71 Nour 1 read, 76 Lead 1, 75 Lead 1 read','leaves the count and stays in the list');
select lives_ok($$select public.mark_team_chat_mentions('10000000-0000-0000-0000-000000000001',false,'a5084000-0000-0000-0000-000000000002',71)$$,'marked unread');
select lives_ok($$select public.mark_team_chat_mentions('10000000-0000-0000-0000-000000000001',true)$$,'and every one at once');
select is(split_part(pg_temp.bell(),':',1),'0','leaves none unread');
select pg_temp.sign_in(pg_temp.person(2));
select is(split_part(pg_temp.bell(),':',1),'2','another person''s stay as they were');

-- Opening the chat reads those written by then.
select ok(public.open_team_chat('10000000-0000-0000-0000-000000000001','a5084000-0000-0000-0000-000000000001',now()-interval '1 minute'),'the chat opened');
select is(pg_temp.bell(),'1:72 Lead 1 read, 74 Lead 1, 70 Lead 3 read','reads the mentions written up to what was seen, and not a later one');
select throws_ok($$select 1 from public.team_chat_mentions$$,'42501',null,'no signed-in caller reads the table');
select throws_ok($$select public.write_team_chat_mentions('10000000-0000-0000-0000-000000000001','a5084000-0000-0000-0000-000000000001',9,now(),'20000000-0000-0000-0000-000000000002',array['20000000-0000-0000-0000-000000000001']::uuid[],'{}')$$,'42501',null,'nor writes one');
reset role;

-- An Agent hidden since is neither counted nor listed; the browsers are the person's own.
delete from public.member_agent_access where person_id=pg_temp.person(3) and agent_id='a5084000-0000-0000-0000-000000000002';
update public.people set answers_told=false where id=pg_temp.person(3);
insert into public.push_subscriptions(company_id,person_id,endpoint,p256dh,auth) values ('10000000-0000-0000-0000-000000000001',pg_temp.person(3),'https://push.example.com/5084',rpad('B',87,'A'),rpad('A',22,'A'));
set local role authenticated;
select pg_temp.sign_in(pg_temp.person(3));
select is(pg_temp.bell(),'0:76 Lead 1 read, 75 Lead 1 read','one of an Agent hidden since is gone from the bell');
reset role;
set local role service_role;
select is((select b-'browsers' from public.team_chat_mention_browsers('10000000-0000-0000-0000-000000000001',pg_temp.person(3),'a5084000-0000-0000-0000-000000000001',pg_temp.person(1)) b),
 (select jsonb_build_object('slug',o.slug,'agent','Lead','by',(select name from public.people where id=pg_temp.person(1))) from public.companies o where o.id='10000000-0000-0000-0000-000000000001'),'a mention''s browsers come with who and the Agent, the switch for answers off or on');
select is(public.team_chat_mention_browsers('10000000-0000-0000-0000-000000000001',pg_temp.person(3),'a5084000-0000-0000-0000-000000000002',pg_temp.person(1)),null,'none for an Agent they no longer see');
select is(public.team_chat_mention_browsers('10000000-0000-0000-0000-000000000001',pg_temp.person(4),'a5084000-0000-0000-0000-000000000001',pg_temp.person(1)),null,'nor for a Member who left');
select is(public.team_chat_mention_browsers('10000000-0000-0000-0000-000000000001',pg_temp.person(2),'a5084000-0000-0000-0000-000000000001',pg_temp.person(1)),null,'nor for one who turned on no browser');
reset role;

-- An opening waits for a mention of its reader being written, as the mention waited for it above.
set local role authenticated;
select pg_temp.sign_in(pg_temp.person(1));
select ok(not pg_temp.holds(pg_temp.person(1),2) and public.open_team_chat('10000000-0000-0000-0000-000000000001','a5084000-0000-0000-0000-000000000002') and pg_temp.holds(pg_temp.person(1),2),'an opening takes the place a mention of its reader takes');
reset role;
select * from finish();
rollback;
