begin;
create extension if not exists pgtap with schema extensions;
select plan(39);
-- #5083: who reacted to which message of an Agent's Team chat is one row for a person and a message, written by gtmworks's server
-- alone and read through team_chat_reactions_of, which names the Member, a removed one too. Each reaction on the Agent's own message is
-- told to it once, with the next message sent. PQ Learning: 1 Owner, 2 Manager, 3 Contributor, 4 Viewer; another Company's Member
-- (b5083…) reads and writes nothing here.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a5083000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f5083000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('a5083000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f5083000-0000-0000-0000-000000000002','Nour',false,'co-10000000000000000000000000000001');
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
 ('00000000-0000-0000-0000-000000000000','b5083000-0000-0000-0000-000000000001','authenticated','authenticated','team-chat-reactions-other@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into public.people(id,name) values ('b5083000-0000-0000-0000-000000000001','From another Company');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000002','b5083000-0000-0000-0000-000000000001','manager');
insert into public.team_chat_writers(company_id,agent_id,person_id,delivery_id) values
 ('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a5083aaaaaaaaaaaaaaaaaaaaaaaaaaa'),
 ('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a5083bbbbbbbbbbbbbbbbbbbbbbbbbbb');
create function pg_temp.react(person int, message bigint, reaction text, of_agent boolean default true, agent int default 1, company int default 1) returns void language sql as $$
 select public.write_team_chat_reaction(('10000000-0000-0000-0000-00000000000'||company)::uuid,('a5083000-0000-0000-0000-00000000000'||agent)::uuid,('20000000-0000-0000-0000-00000000000'||person)::uuid,message,reaction,of_agent); $$;
create function pg_temp.drawn(messages bigint[], since timestamptz default null, agent int default 1) returns text language sql as $$
 select string_agg((r->>'message')||' '||coalesce(r->>'reaction','none')||' '||(r->>'mine'),', ' order by (r->>'message')::bigint, r->>'reaction') from jsonb_array_elements(
  public.team_chat_reactions_of('10000000-0000-0000-0000-000000000001',('a5083000-0000-0000-0000-00000000000'||agent)::uuid,messages,'{}',since)->'reactions') r; $$;
grant execute on function pg_temp.react(int,bigint,text,boolean,int,int), pg_temp.drawn(bigint[],timestamptz,int) to service_role, authenticated;

-- The server writes, for a Member who may write and sees the Agent.
set local role service_role;
select lives_ok($$select pg_temp.react(1,7,'good')$$,'the server writes the Owner''s reaction');
select lives_ok($$select pg_temp.react(2,7,'good')$$,'a Manager''s on the same message');
select lives_ok($$select pg_temp.react(3,7,'idea')$$,'and a Contributor''s');
select is((select count(*)::int from public.team_chat_reactions),3,'each is a row of its own, so two at the same moment both stay');
select lives_ok($$select pg_temp.react(2,7,'notRight')$$,'another reaction');
select is((select reaction from public.team_chat_reactions where person_id='20000000-0000-0000-0000-000000000002'),'notRight','takes the place of the first: one for a person and a message');
select throws_ok($$select pg_temp.react(4,7,'good')$$,'42501','teamChatNotAllowed','a Viewer''s is refused');
select throws_ok($$select pg_temp.react(2,7,'good',true,2)$$,'P0002','teamChatNotFound','and one on an Agent hidden from them');
select throws_ok($$select pg_temp.react(1,7,'good',true,1,2)$$,'P0002','teamChatNotFound','and one under another Company');
select throws_ok($$select pg_temp.react(1,7,'party')$$,'23514',null,'and one that is none of the six');
select lives_ok($$select pg_temp.react(1,9,'love',false)$$,'a reaction on a Member''s message');
select lives_ok($$select pg_temp.react(1,8,null)$$,'none taken off where there was none');
select is((select count(*)::int from public.team_chat_reactions where message_id=8),0,'writes no row');

-- The Agent is told of each once, with the next message sent.
select is((select string_agg(message||' '||reaction,', ' order by reaction) from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-1')),'7 good, 7 idea, 7 notRight','the next message takes those on the Agent''s own messages alone');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-1')),3,'the same send tried again is given the same');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-2')),0,'the message after it none');
select lives_ok($$select public.untake_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-1')$$,'a message that did not go');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-3')),3,'leaves them for the next');
select lives_ok($$select pg_temp.react(1,7,'good')$$,'the same reaction again');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-4')),0,'is not told again');
select lives_ok($$select pg_temp.react(1,7,'done')$$,'another one');
select is((select string_agg(message||' '||reaction,', ') from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-5')),'7 done','is');
select lives_ok($$select pg_temp.react(3,7,null)$$,'one taken off');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','key-6')),0,'is told as nothing');
insert into public.team_chat_reactions(company_id,agent_id,message_id,person_id,reaction,of_agent) select '10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000002',n,'20000000-0000-0000-0000-000000000001','good',true from generate_series(1,25) n;
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000002','key-7')),20,'at most twenty go with one message');
select is((select count(*)::int from public.take_team_chat_reactions('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000002','key-8')),5,'and the rest with the next');
reset role;

-- A Member of the Company who sees the Agent reads them, a Viewer too.
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
update public.people set name='Nour' where id='20000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(pg_temp.drawn(array[7]),'7 done false, 7 notRight false, 7 none false','a Viewer reads who reacted, and one taken off as none');
select is((select r->>'name' from jsonb_array_elements(public.team_chat_reactions_of('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001',array[7])->'reactions') r where r->>'reaction'='notRight'),'Nour','a Member who left keeps their name on what they put');
select is(pg_temp.drawn(array[1]::bigint[]),null,'none of a message nobody reacted to');
select is(pg_temp.drawn(array[1]::bigint[],now()-interval '1 minute'),'7 done false, 7 notRight false, 7 none false, 9 love false','and those of any message changed since the last read');
select is(pg_temp.drawn(array[1]::bigint[],now()+interval '1 minute'),null,'none changed since');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(pg_temp.drawn(array[9]),'9 love true','the reader''s own is told as theirs');
select is((select own from (select public.team_chat_reactions_of('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001',array[7],array['a5083aaaaaaaaaaaaaaaaaaaaaaaaaaa','a5083bbbbbbbbbbbbbbbbbbbbbbbbbbb'])->'own' own) o),'["a5083bbbbbbbbbbbbbbbbbbbbbbbbbbb"]'::jsonb,'with the messages the reader wrote');
select throws_ok($$insert into public.team_chat_reactions(company_id,agent_id,message_id,person_id,reaction,of_agent) values ('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001',9,'20000000-0000-0000-0000-000000000002','good',true)$$,'42501',null,'no Member writes the table');
select throws_ok($$select public.write_team_chat_reaction('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',9,'good',true)$$,'42501',null,'nor calls the writing function');
-- An Agent hidden from them, and another Company's Member.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is(public.team_chat_reactions_of('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000002',array[1,2,3],'{}',now()-interval '1 day'),null,'nobody reads a reaction of the chat of an Agent they may not see');
select is((select count(*)::int from public.team_chat_reactions where agent_id='a5083000-0000-0000-0000-000000000002'),0,'nor its rows');
select set_config('request.jwt.claim.sub','b5083000-0000-0000-0000-000000000001',true);
select is(public.team_chat_reactions_of('10000000-0000-0000-0000-000000000001','a5083000-0000-0000-0000-000000000001',array[7]),null,'nor does a Member of another Company');
select is((select count(*)::int from public.team_chat_reactions),0,'read any');
reset role;
select * from finish();
rollback;
