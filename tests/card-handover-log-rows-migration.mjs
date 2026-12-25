import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #5044 (ADR 0072): on an install that ran the old board's releases, the Activity log row of a handover asked in a
// private Conversation sits on that Conversation's Card with the job's words and no `private` mark, and every Member who
// sees both Agents reads it. The rows are written here as that release's lead_hand_to_agent wrote them; the migration
// closes them to all but the Conversation's person and the Company's Administrators, and leaves a Channel's as it was.
const name='20270823050440_card_handover_log_rows_private';
const migration=readFileSync(`supabase/migrations/${name}.sql`,'utf8');
const verify=readFileSync(`supabase/migrations/${name}.verify.sql`,'utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
const from='a5044000-0000-4000-8000-000000000001';
const to='a5044000-0000-4000-8000-000000000002';
const chat='c5044000-0000-4000-8000-000000000001';
const channel='c5044000-0000-4000-8000-000000000002';
const people={administrator:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',contributor:'20000000-0000-0000-0000-000000000003',other:'d5044000-0000-4000-8000-000000000001'};
// Every row by the job it names, which is how the reads below tell them apart: what it sits on, its source, its source's
// number and what its writer adds to the details.
/** @type {[string,string,string,number,Record<string,any>][]} */
const chatRows=[
 ['asked_in_private','card','agent_handovers',950440001,{}],
 // 20270515000000's handover_hand_to_agent names the Channel in every row, and a private Conversation's is null.
 ['handed_on_in_private','card','agent_handovers',950440002,{channel_id:null}],
];
// A row whose handover is gone names nobody to keep it for, so it is the Administrators' alone.
/** @type {typeof chatRows} */
const orphan=[['handover_gone','card','agent_handovers',950440003,{}]];
// A Channel's handover, on the Channel's Card or on its Agent: its Channel already closes it, and it is not touched.
/** @type {typeof chatRows} */
const channelRows=[
 ['asked_in_channel','card','agent_handovers',950440004,{channel_id:channel}],
 ['asked_in_channel_no_card','agent','agent_handovers',950440005,{channel_id:channel}],
];
/** @type {typeof chatRows} */
const boardRows=[['card_moved','card','work_activity',950440001,{}]];
const names=(...rows)=>rows.flat().map(([goal])=>goal).sort().join(' ');
const everything=names(chatRows,orphan,channelRows,boardRows);
const read=`(select string_agg(details->>'goal',' ' order by details->>'goal') from public.company_log where agent_id='${to}')`;
const as=person=>`select set_config('request.jwt.claim.sub','${people[person]}',true);`;
const changed=before=>`(select count(*)::int from ((select * from public.company_log except select * from ${before}) union all (select * from ${before} except select * from public.company_log)) d)`;
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
create temp table untouched as select * from public.company_log;
${migration}
select is(${changed('untouched')},0,'an install with no such row: the update changes nothing');

insert into auth.users(id,email) values ('${people.other}','other-5044@example.com');
insert into public.people(id,name) values ('${people.other}','Other') on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values ('${company}','${people.other}','contributor');
insert into public.hermes_agents(id,company_id,name,is_default,profile) values
 ('${from}','${company}','Dina',false,'log-5044-from'),('${to}','${company}','Adam',false,'log-5044-to');
insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',p,a
 from unnest(array['${people.manager}','${people.contributor}','${people.other}']::uuid[]) p, unnest(array['${from}','${to}']::uuid[]) a on conflict do nothing;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${chat}','${company}','${people.contributor}','${from}','Dina');
insert into public.agent_handovers(id,company_id,conversation_id,run_id,call_id,from_agent,to_agent,goal,state,closed_at) overriding system value values
 ${chatRows.map(([goal,,,id],n)=>`(${id},'${company}','${chat}','run-5044','call-${n}','${from}','${to}','${goal}','failed',now())`).join(',\n ')};
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at) values
 ${[...chatRows,...orphan,...channelRows,...boardRows].map(([goal,subject,source,id,details])=>`('${company}','${from}','agent','Dina','${subject}',${subject==='card'?5044:'null'},'${to}',${subject==='card'?`'${to}','${from}'`:'null,null'},'agent_handed_to','${JSON.stringify({agent_name:'Dina',to_name:'Adam',goal,...details})}','${source}',${id},now())`).join(',\n ')};
create temp table written as select * from public.company_log;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
${as('other')}
select is(${read},'${names(chatRows,orphan,boardRows)}','before the update another Contributor who sees both Agents reads the job asked in a private Conversation');
${as('manager')}
select is(${read},'${names(chatRows,orphan,boardRows)}','and so does a Manager');
reset role;
${migration}

set local role authenticated;
${as('other')}
select is(${read},'${names(boardRows)}','after it, another Contributor who sees both Agents reads only the Card''s own rows');
${as('manager')}
select is(${read},'${names(boardRows)}','and so does a Manager');
${as('contributor')}
select is(${read},'${names(chatRows,boardRows)}','the Conversation''s person reads every handover of it');
${as('administrator')}
select is(${read},'${everything}','an Administrator reads them all, one whose person is not known too');
reset role;
select is((select count(*)::int from public.company_log l join written w using (id) where w.details->>'goal' in ('${names(channelRows,boardRows).split(' ').join("','")}') and l is distinct from w),0,
 'a Channel''s handover and the Card''s own rows are as they were written');
select is((select count(*) from public.company_log),(select count(*) from written),'no row is added or taken away');
select is((select count(*)::int from public.company_log l join written w using (id) where l.details-'private'-'teller' is distinct from w.details-'private'-'teller'
  or to_jsonb(l)-'details' is distinct from to_jsonb(w)-'details'),0,'and nothing else of any row is rewritten');
create temp table closed as select * from public.company_log;
${migration}
select is(${changed('closed')},0,'the update run again changes nothing');
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select throws_ok($$update public.company_log set action='x' where agent_id='${to}'$$,'42501','logIsPermanent','the log is permanent again');
select throws_ok($$delete from public.company_log where agent_id='${to}'$$,'42501','logIsPermanent','and no row of it can be deleted');
select ok(exists(select 1 from public.company_log where details->>'goal'='handover_gone' and details->>'private'='true' and not details ? 'teller'),'a row whose handover is gone is marked with no teller');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
