import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #3902: an Administrator reads every Conversation in their Company; its owner and an Administrator read its rows, and
// no other Member (a Manager included) does. The page reads' own list stays the reader's own.
const migration=readFileSync('supabase/migrations/20270721039020_conversation_admin_read.sql','utf8');
const verify=readFileSync('supabase/migrations/20270721039020_conversation_admin_read.verify.sql','utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002', member='20000000-0000-0000-0000-000000000003', viewer='20000000-0000-0000-0000-000000000004';
const agent='a3902000-0000-4000-8000-000000000001';
const memberChat='c3902000-0000-4000-8000-000000000001', adminChat='c3902000-0000-4000-8000-000000000002', managerChat='c3902000-0000-4000-8000-000000000003';
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(19);
${migration}
do $$ begin
 if not exists(select 1 from public.hermes_agents where company_id='${company}' and is_default) then
  insert into public.hermes_agents(id,company_id,name,is_default,profile) values('${agent}','${company}','Lead',true,'co-${company.replaceAll('-','')}');
 end if;
end $$;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,read_at)
 select '${memberChat}','${company}','${member}',id,'Lead','s-member',null from public.hermes_agents where company_id='${company}' and is_default;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,read_at)
 select '${adminChat}','${company}','${owner}',id,'Lead','s-admin',now() from public.hermes_agents where company_id='${company}' and is_default;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,read_at)
 select '${managerChat}','${company}','${manager}',id,'Lead','s-manager',now() from public.hermes_agents where company_id='${company}' and is_default;
insert into public.conversation_messages(company_id,conversation_id,author,person_id,author_name,body,send_key,run_id)
 values('${company}','${memberChat}','person','${member}','Mona','hello',gen_random_uuid(),'run-3902');
insert into public.conversation_attachments(company_id,conversation_id,name,content_type,size,path)
 values('${company}','${memberChat}','brief.pdf','application/pdf',10,'${company}/conversations/${memberChat}/brief.pdf');
insert into public.conversation_notes(company_id,conversation_id,person_id,author_name,addressed_to,addressed_name,body,send_key)
 values('${company}','${memberChat}','${member}','Mona','${owner}','Omar','note',gen_random_uuid());
insert into public.conversation_queued_turns(conversation_id,send_key,company_id,person_id,agent_id,message)
 select '${memberChat}',gen_random_uuid(),'${company}','${member}',id,'queued' from public.hermes_agents where company_id='${company}' and is_default;
insert into public.conversation_run_ends(company_id,conversation_id,run_id,outcome) values('${company}','${memberChat}','run-3902','no_access');
insert into public.conversation_run_ran_out(company_id,conversation_id,run_id,provider,account,place) values('${company}','${memberChat}','run-3902','openai','main',1);
insert into public.conversation_run_resets(company_id,conversation_id,run_id,resets_at) values('${company}','${memberChat}','run-3902',now()+interval '1 hour');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','${owner}',true);
select is((select count(*)::int from public.conversations where id in ('${memberChat}','${adminChat}','${managerChat}')),3,'Administrator reads every Member''s Conversations and another Administrator''s');
select is((select count(*)::int from public.conversation_messages where conversation_id='${memberChat}'),1,'Administrator reads another''s messages');
select is((select count(*)::int from public.conversation_attachments where conversation_id='${memberChat}'),1,'Administrator reads another''s attachments');
select is((select count(*)::int from public.conversation_notes where conversation_id='${memberChat}'),1,'Administrator reads another''s notes');
select is((select count(*)::int from public.conversation_queued_turns where conversation_id='${memberChat}'),1,'Administrator reads another''s queued turns');
select is((select count(*)::int from public.conversation_run_ends where conversation_id='${memberChat}'),1,'Administrator reads another''s run ends');
select is((select count(*)::int from public.conversation_run_ran_out where conversation_id='${memberChat}'),1,'Administrator reads another''s ran-out accounts');
select is((select count(*)::int from public.conversation_run_resets where conversation_id='${memberChat}'),1,'Administrator reads another''s run resets');
select is((select jsonb_array_length(public.company_page_reads('rs-learning')->'conversations')),1,'the page reads'' Conversations stay the Administrator''s own');
select is(public.company_page_reads('rs-learning')->'conversations'->0->>'id','${adminChat}','and name the Administrator''s own Conversation');
select lives_ok($$select public.read_conversations('${company}',array['${memberChat}']::uuid[],true,now(),array[now()]::timestamptz[])$$,'an Administrator''s read call answers');
reset role;
select is((select read_at from public.conversations where id='${memberChat}'),null,'an Administrator''s read leaves the owner''s read_at unchanged');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','${member}',true);
select is((select count(*)::int from public.conversations where id='${memberChat}'),1,'the owner reads their own Conversation');
select is((select count(*)::int from public.conversation_messages where conversation_id='${memberChat}'),1,'and its messages');

select set_config('request.jwt.claim.sub','${manager}',true);
select is((select count(*)::int from public.conversations where id in ('${memberChat}','${adminChat}','${managerChat}')),1,'a Manager reads only their own Conversation');
select is((select count(*)::int from public.conversation_messages where conversation_id='${memberChat}'),0,'and none of another''s messages');

select set_config('request.jwt.claim.sub','${viewer}',true);
select is((select count(*)::int from public.conversations where id in ('${memberChat}','${adminChat}','${managerChat}')),0,'a Viewer reads none of another''s Conversations');
select is((select count(*)::int from public.conversation_messages where conversation_id='${memberChat}'),0,'and none of their messages');
reset role;
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
