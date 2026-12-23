import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #4165: an install updated to this release brings every Conversation still linked to its Agent to the Agent's present
// name, leaving a Conversation whose Agent was removed (agent_id is null) with the name it has, and changing nothing else
// on the row. The database this runs on already has the migration.
const migration=readFileSync('supabase/migrations/20270805041650_agent_rename_conversations.sql','utf8');
const verify=readFileSync('supabase/migrations/20270805041650_agent_rename_conversations.verify.sql','utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
const agent='e4165000-0000-0000-0000-000000000001';
const kept='c4165000-0000-0000-0000-000000000001', detached='c4165000-0000-0000-0000-000000000002';
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
 values('${agent}','${company}','f4165000-0000-0000-0000-000000000001','Docs Desk',false,'ag-e4165000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,last_message_at,read_at) values
 ('${kept}','${company}','20000000-0000-0000-0000-000000000001','${agent}','FAQ Tuesday','2026-01-02 03:04:05+00','2026-01-03 04:05:06+00'),
 ('${detached}','${company}','20000000-0000-0000-0000-000000000001',null,'Gone Agent','2026-01-02 03:04:05+00',null);
select is((select agent_name from public.conversations where id='${kept}'),'FAQ Tuesday','before the update a Conversation keeps its Agent''s old name');
${migration}
select is((select agent_name from public.conversations where id='${kept}'),'Docs Desk','the update brings a linked Conversation to its Agent''s present name');
select is((select agent_name from public.conversations where id='${detached}'),'Gone Agent','a removed Agent''s Conversation keeps the name it has');
select is((select last_message_at='2026-01-02 03:04:05+00'::timestamptz and read_at='2026-01-03 04:05:06+00'::timestamptz from public.conversations where id='${kept}'),true,'the update changes neither last_message_at nor the read mark');
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select is((select position('update public.conversations set agent_name=kept' in pg_get_functiondef('public.rename_agent(uuid,uuid,text,uuid)'::regprocedure))>0),true,'the rename writes its Conversations'' names too');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
