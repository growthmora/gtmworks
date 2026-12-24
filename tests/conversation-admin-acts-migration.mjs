import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #3903: the migrated database lets a Conversation's owner or a Company Administrator write and act in it, records who
// wrote its messages in conversation_writers (about people, never the words), keeps the owner's own pin/read marks
// own-only, and makes a branch the brancher's Conversation.
const migration=readFileSync('supabase/migrations/20270722039030_conversation_admin_acts.sql','utf8');
const cutover=readFileSync('supabase/migrations/20270722039031_conversation_admin_acts_cutover.sql','utf8');
const verify=readFileSync('supabase/migrations/20270722039030_conversation_admin_acts.verify.sql','utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001',manager='20000000-0000-0000-0000-000000000002',contributor='20000000-0000-0000-0000-000000000003',viewer='20000000-0000-0000-0000-000000000004';
const agent='a3903000-0000-4000-8000-000000000001';
const memberChat='c3903000-0000-4000-8000-000000000001',adminChat='c3903000-0000-4000-8000-000000000002',tempChat='c3903000-0000-4000-8000-000000000003',branchChat='c3903000-0000-4000-8000-000000000004';
const k1='d3903000-0000-4000-8000-000000000001',k2='d3903000-0000-4000-8000-000000000002',k3='d3903000-0000-4000-8000-000000000003';
const lead=`(select id from public.hermes_agents where company_id='${company}' and is_default order by id limit 1)`;
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(40);
${migration}
${cutover}
-- The replay makes this function again beside the one that took its place with the message's uid (#4482): the calls below
-- are the standing one's.
drop function public.record_conversation_writer(uuid,uuid,uuid,uuid,bigint);
do $$ begin
 if not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default) then
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values('${agent}','${company}','Lead',true,'co-${company.replaceAll('-','')}');
 end if;
end $$;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select '${memberChat}','${company}','${contributor}',id,'Lead','s-member-3903' from public.hermes_agents where company_id='${company}' and is_default order by id limit 1;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select '${adminChat}','${company}','${owner}',id,'Lead','s-admin-3903' from public.hermes_agents where company_id='${company}' and is_default order by id limit 1;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id)
 select '${tempChat}','${company}','${contributor}',id,'Lead','s-temp-3903' from public.hermes_agents where company_id='${company}' and is_default order by id limit 1;

-- The same owner-or-Company-Administrator clause #3902 gave reads now decides who acts.
select is(public.conversation_can_act('${company}','${memberChat}','${owner}'),true,'an Administrator may act in another person''s Conversation');
select is(public.conversation_can_act('${company}','${memberChat}','${contributor}'),true,'the Conversation''s owner may act in it');
select is(public.conversation_can_act('${company}','${memberChat}','${manager}'),false,'a Manager who is not its owner may not act in it');
select is(public.conversation_can_act('${company}','${adminChat}','${contributor}'),false,'a Contributor who is not its owner may not act in it');
select is(public.conversation_can_act('${company}','${adminChat}','${viewer}'),false,'a Viewer who is not its owner may not act in it');

-- The acts through the database: send, queue, model, archive/restore and delete.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','${owner}',true);
select is((select public.start_engine_conversation('${company}','${memberChat}',${lead},'Admin writes')->>'state'),'engine','an Administrator sends in another person''s Conversation');
select is((select public.queue_conversation_turn('${memberChat}','${company}',${lead},'${k1}'::uuid,'Queued by admin')->>'state'),'queued','an Administrator queues a message in it');
select is(public.set_conversation_model('${company}','${memberChat}','{"provider":"anthropic","model":"claude-opus-4-6"}'::jsonb),'{"provider":"anthropic","model":"claude-opus-4-6"}'::jsonb,'an Administrator sets the session model of another''s Conversation');
select is((select count(*)::int from public.archive_conversations('${company}',array['${memberChat}']::uuid[])),1,'an Administrator archives another person''s archived mark');
select is((select count(*)::int from public.restore_conversations('${company}',array['${memberChat}']::uuid[])),1,'and restores it');
select is((select count(*)::int from public.log_conversations_archived('${company}',array['${memberChat}']::uuid[],false)),1,'and logs its archive act as theirs');
select is(public.conversation_deletable('${company}','${tempChat}'),true,'an Administrator may delete another person''s Conversation');
select is(public.delete_conversation('${company}','${tempChat}','Deleted by admin','s-temp-3903'),true,'and the delete removes its row with an Activity log row naming the Administrator');

-- Who wrote each message: service role records the send key and Engine row, authenticated readers see the row by the
-- Conversation's read policy, and nobody else sees it.
reset role;
set local role service_role;
select is(public.record_conversation_writer('${company}','${memberChat}','${k2}'::uuid,'${owner}',42),true,'the server records an Administrator as the writer of a message by its send key and Engine row');
select is(public.record_conversation_writer('${company}','${adminChat}','${k3}'::uuid,'${owner}',43),true,'and records the owner''s own writer row');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','${owner}',true);
select is((select count(*)::int from public.conversation_writers where conversation_id='${memberChat}'),1,'an Administrator reads who wrote in another person''s Conversation');
select set_config('request.jwt.claim.sub','${contributor}',true);
select is((select count(*)::int from public.conversation_writers where conversation_id='${memberChat}'),1,'its owner reads its writers');
select set_config('request.jwt.claim.sub','${manager}',true);
select is((select count(*)::int from public.conversation_writers where conversation_id='${adminChat}'),0,'a Manager who is not the owner reads none of another''s writers');
select set_config('request.jwt.claim.sub','${contributor}',true);
select is((select count(*)::int from public.conversation_writers where conversation_id='${adminChat}'),0,'a Contributor who is not the owner reads none of another''s writers');
select set_config('request.jwt.claim.sub','${viewer}',true);
select is((select count(*)::int from public.conversation_writers where conversation_id='${adminChat}'),0,'a Viewer who is not the owner reads none of another''s writers');

-- Non-owners are refused the database acts too.
select set_config('request.jwt.claim.sub','${manager}',true);
select throws_ok($$select public.start_engine_conversation('${company}','${adminChat}',${lead},'Manager writes')$$,'P0002','conversationNotFound','a Manager who is not the owner cannot send in another person''s Conversation');
select set_config('request.jwt.claim.sub','${contributor}',true);
select throws_ok($$select public.start_engine_conversation('${company}','${adminChat}',${lead},'Contributor writes')$$,'P0002','conversationNotFound','a Contributor who is not the owner cannot send in another person''s Conversation');
select set_config('request.jwt.claim.sub','${viewer}',true);
select throws_ok($$select public.start_engine_conversation('${company}','${adminChat}',${lead},'Viewer writes')$$,'42501','conversationNotAllowed','a Viewer cannot send in another person''s Conversation');
select set_config('request.jwt.claim.sub','${manager}',true);
select is((select count(*)::int from public.archive_conversations('${company}',array['${adminChat}']::uuid[])),0,'a Manager who is not the owner archives none of another person''s Conversations');
select is(public.conversation_deletable('${company}','${adminChat}'),false,'and cannot delete them');
select throws_ok($$select public.queue_conversation_turn('${adminChat}','${company}',${lead},'d3903000-0000-4000-8000-000000000004'::uuid,'Manager queues')$$,'P0002','conversationNotFound','nor queue in them');
select throws_ok($$select public.set_conversation_model('${company}','${adminChat}','{"provider":"anthropic","model":"claude-haiku-4-5"}'::jsonb)$$,'P0002','conversationNotFound','nor set their session model');
select set_config('request.jwt.claim.sub','${contributor}',true);
select throws_ok($$select public.queue_conversation_turn('${adminChat}','${company}',${lead},'d3903000-0000-4000-8000-000000000005'::uuid,'Contributor queues')$$,'P0002','conversationNotFound','a Contributor who is not the owner cannot queue in another person''s Conversation');
select throws_ok($$select public.set_conversation_model('${company}','${adminChat}','{"provider":"anthropic","model":"claude-haiku-4-5"}'::jsonb)$$,'P0002','conversationNotFound','nor set its session model');
select set_config('request.jwt.claim.sub','${viewer}',true);
select throws_ok($$select public.queue_conversation_turn('${adminChat}','${company}',${lead},'d3903000-0000-4000-8000-000000000006'::uuid,'Viewer queues')$$,'42501','conversationNotAllowed','a Viewer cannot queue in another person''s Conversation');
select throws_ok($$select public.set_conversation_model('${company}','${adminChat}','{"provider":"anthropic","model":"claude-haiku-4-5"}'::jsonb)$$,'42501','conversationNotAllowed','nor set its session model');

-- An Administrator's Always allow holds the Agent while the Engine is told, and lets it go after, in another's Conversation too.
select set_config('request.jwt.claim.sub','${owner}',true);
create temp table held as select public.begin_permission_delivery('${company}','${memberChat}') as until;
select isnt((select until from held),null,'an Administrator holds the Agent for an Always allow in another person''s Conversation');
select public.end_permission_delivery('${company}','${memberChat}',(select until from held));
create temp table again as select public.begin_permission_delivery('${company}','${memberChat}') as until;
select isnt((select until from again),null,'once it ended, the next one need not wait the minute out');
select set_config('request.jwt.claim.sub','${contributor}',true);
select public.end_permission_delivery('${company}','${memberChat}',(select until from again));
select set_config('request.jwt.claim.sub','${owner}',true);
select is(public.begin_permission_delivery('${company}','${memberChat}'),null,'and nobody else ends a hold that is not theirs');

-- The owner's own marks stay the owner's alone.
select set_config('request.jwt.claim.sub','${owner}',true);
select is((select count(*)::int from public.pin_conversations('${company}',array['${memberChat}']::uuid[],true)),0,'an Administrator cannot pin another person''s Conversation');
select is((select count(*)::int from public.read_conversations('${company}',array['${memberChat}']::uuid[],true,now(),array[now()]::timestamptz[])),0,'nor mark it read');

-- A branch is the brancher's own Conversation.
reset role;
set local role service_role;
select is(public.branch_conversation_row('${company}','${owner}','${memberChat}','${branchChat}'::uuid,'s-branch-3903'),'${branchChat}'::uuid,'an Administrator branches another person''s Conversation');
reset role;
select is((select person_id from public.conversations where id='${branchChat}'),'${owner}'::uuid,'and the branch belongs to the Administrator who made it');
set local role service_role;
select throws_ok($$select public.branch_conversation_row('${company}','${manager}','${memberChat}','${branchChat.replace('0004','0005')}'::uuid,'s-branch-denied')$$,'P0002','conversationNotFound','a Manager who is not the owner cannot branch another person''s Conversation');

select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every migration verification check passes');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
