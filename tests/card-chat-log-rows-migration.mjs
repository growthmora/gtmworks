import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #4478 (ADR 0072): on an install that ran the old board's releases, the Activity log row of a private Conversation tied
// to a Card sits on that Card with no `private` mark, and every Member who sees the Agent reads it. The rows are written
// here as that release's log_chat_event wrote them; the migration closes them to all but the Conversation's person and
// the Company's Administrators, and leaves every other row as it was.
const name='20270822044780_card_chat_log_rows_private';
const migration=readFileSync(`supabase/migrations/${name}.sql`,'utf8');
const verify=readFileSync(`supabase/migrations/${name}.verify.sql`,'utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
const agent='a4478000-0000-4000-8000-000000000001';
const chat='c4478000-0000-4000-8000-000000000001';
const people={administrator:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',contributor:'20000000-0000-0000-0000-000000000003',other:'d4478000-0000-4000-8000-000000000001'};
// Every row of the old board: its name here, who made it, its source, its source's number and its details.
/** @type {[string,string,string,number,Record<string,any>][]} */
const chatRows=[
 ['draft_shown',agent,'reply_cards',944780001,{card:{kind:'draft',title:'Autumn plan'}}],
 ['question_answered',people.contributor,'reply_card_answers',944780002,{question:{text:'Which offer?',answer:'The second'}}],
 ['step_done',people.contributor,'reply_card_answers',944780003,{hand:{title:'Send the file'}}],
 ['archived',people.contributor,'conversation_archives',944780004,{title:'Autumn plan'}],
];
// An Agent's row whose stored card is gone names nobody to keep it for, so it is the Administrators' alone.
/** @type {typeof chatRows} */
const orphan=[['shown_no_card',agent,'reply_cards',944780005,{card:{kind:'draft',title:'Spring plan'}}]];
/** @type {typeof chatRows} */
const boardRows=[
 ['card_moved',people.contributor,'work_activity',944780001,{to:'Review'}],
 ['card_noted',people.contributor,'work_comments',944780001,{}],
];
const names=(...rows)=>rows.flat().map(([action])=>action).sort().join(' ');
const everything=names(chatRows,orphan,boardRows);
const read=`(select string_agg(action,' ' order by action) from public.company_log where agent_id='${agent}')`;
const as=person=>`select set_config('request.jwt.claim.sub','${people[person]}',true);`;
const changed=before=>`(select count(*)::int from ((select * from public.company_log except select * from ${before}) union all (select * from ${before} except select * from public.company_log)) d)`;
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
create temp table untouched as select * from public.company_log;
${migration}
select is(${changed('untouched')},0,'an install with no such row: the update changes nothing');

insert into auth.users(id,email) values ('${people.other}','other-4478@example.com');
insert into public.people(id,name) values ('${people.other}','Other') on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values ('${company}','${people.other}','contributor');
insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${company}','Dina',false,'log-4478');
insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',p,'${agent}'
 from unnest(array['${people.manager}','${people.contributor}','${people.other}']::uuid[]) p on conflict do nothing;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${chat}','${company}','${people.contributor}','${agent}','Dina');
insert into public.reply_cards(id,company_id,conversation_id,run_id,call_id,kind,title,content) overriding system value values
 (944780001,'${company}','${chat}','run-4478','call-1','draft','Autumn plan','{"line":"A plan","rows":[]}');
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,agent_id,card_agent_id,card_conversation_agent_id,action,details,source,source_id,created_at) values
 ${[...chatRows,...orphan,...boardRows].map(([action,actor,source,id,details])=>`('${company}','${actor}','${actor===agent?'agent':'person'}','Name','card',4478,'${agent}','${agent}','${agent}','${action}','${JSON.stringify(details)}','${source}',${id},now())`).join(',\n ')};
create temp table written as select * from public.company_log;

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
${as('other')}
select is(${read},'${everything}','before the update another Contributor reads every row of the Card, its private Conversation''s too');
reset role;
${migration}

set local role authenticated;
${as('other')}
select is(${read},'${names(boardRows)}','after it, another Contributor who sees the Agent reads only the Card''s own rows');
${as('manager')}
select is(${read},'${names(boardRows)}','and so does a Manager');
${as('contributor')}
select is(${read},'${names(chatRows,boardRows)}','the Conversation''s person reads every row of it, the Agent''s included');
${as('administrator')}
select is(${read},'${everything}','an Administrator reads them all, one whose person is not known too');
reset role;
select is((select count(*)::int from public.company_log l join written w using (id) where l.source in ('work_activity','work_comments') and l is distinct from w),0,
 'a row that was never a private Conversation''s is as it was written');
select is((select count(*) from public.company_log),(select count(*) from written),'no row is added or taken away');
select is((select count(*)::int from public.company_log l join written w using (id) where l.details-'private'-'teller' is distinct from w.details-'private'-'teller'
  or to_jsonb(l)-'details' is distinct from to_jsonb(w)-'details'),0,'and nothing else of any row is rewritten');
create temp table closed as select * from public.company_log;
${migration}
select is(${changed('closed')},0,'the update run again changes nothing');
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select throws_ok($$update public.company_log set action='x' where agent_id='${agent}'$$,'42501','logIsPermanent','the log is permanent again');
select throws_ok($$delete from public.company_log where agent_id='${agent}'$$,'42501','logIsPermanent','and no row of it can be deleted');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
