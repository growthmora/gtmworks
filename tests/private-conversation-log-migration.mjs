import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #4454 (ADR 0072): an Activity log row with the title or the words of a private Conversation is read by its person and
// the Company's Administrators, never by a Manager or another Contributor. The database this runs on already has the
// migration, so the rule before it (#3995's) is put back first: rows are written under it, a Manager reads them, and the
// migration closes them without changing one.
const migration=readFileSync('supabase/migrations/20270813044540_private_conversation_log_read.sql','utf8');
const verify=readFileSync('supabase/migrations/20270813044540_private_conversation_log_read.verify.sql','utf8').trim().replace(/;$/,'');
const ruleBefore=/alter policy company_log_read[\s\S]*?;/.exec(readFileSync('supabase/migrations/20270801039950_viewer_member_history.sql','utf8'))?.[0];
if(!ruleBefore) throw new Error('the rule before this migration was not found');
const company='10000000-0000-0000-0000-000000000001';
const agent='a4454000-0000-4000-8000-000000000001';
const people={administrator:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',contributor:'20000000-0000-0000-0000-000000000003',other:'d4454000-0000-4000-8000-000000000001'};
const chats=['c4454000-0000-4000-8000-000000000001','c4454000-0000-4000-8000-000000000002'];
// One row of each other kind written with `private`, as its writer writes it: its name here, its source, what it adds to
// its details, and whether a Manager still reads it.
/** @type {[string,string,Record<string,any>,boolean][]} */
const kinds=[
 ['agent_card_shown','reply_cards',{private:true,card:{kind:'draft',title:'Autumn plan'}},false],
 ['agent_question_answered','reply_card_answers',{private:true,question:{text:'Which offer?',answer:'The second'}},false],
 ['agent_hand_done','reply_card_answers',{private:true,hand:{title:'Send the file'}},false],
 ['agent_permission_decided','reply_card_answers',{private:true,permission:{text:'List the folder',choice:'once'}},false],
 ['conversation_archived','conversation_archives',{private:true,title:'Autumn plan'},false],
 ['a_later_kind','conversation_archives',{private:true},false],
 ['agent_change_proposed','hermes_agent_audit',{private:'owners'},false],
 ['agent_rule_suggested','hermes_agent_audit',{private:true,rule:'Write in short lines'},true],
 ['conversation_message','outside_assistant',{private:true},true],
 ['member_invited','member_invitations',{private:'managers'},true],
];
const read=`(select string_agg(action,' ' order by action) from public.company_log where agent_id='${agent}' and action<>'conversation_deleted')`;
const deleted=`(select string_agg(details->>'title',' ' order by id) from public.company_log where agent_id='${agent}' and action='conversation_deleted')`;
const named=managers=>kinds.filter(([,,,open])=>open||!managers).map(([name])=>name).sort().join(' ');
const as=person=>`select set_config('request.jwt.claim.sub','${people[person]}',true);`;
const erase=n=>`${as('contributor')}
select is(public.delete_conversation('${company}','${chats[n]}','${['Before','After'][n]}','s-4454-${n}'),true,'a Contributor deletes a private Conversation of their own');`;
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(18);
${ruleBefore}
insert into auth.users(id,email) values ('${people.other}','other-4454@example.com');
insert into public.people(id,name) values ('${people.other}','Other') on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values ('${company}','${people.other}','contributor');
insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${agent}','${company}','Dina',false,'log-4454');
insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',p,'${agent}'
 from unnest(array['${people.manager}','${people.contributor}','${people.other}']::uuid[]) p on conflict do nothing;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ${chats.map((chat,n)=>`('${chat}','${company}','${people.contributor}','${agent}','Dina','s-4454-${n}')`).join(',')};
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at) values
 ${kinds.map(([action,source,details],n)=>`('${company}','${agent}','agent','Dina','agent','${agent}','${action}','${JSON.stringify({...details,teller:people.contributor})}','${source}',${44540000+n},now())`).join(',\n ')};

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
${erase(0)}
${as('manager')}
select is(${deleted},'Before','before the update a Manager reads the title of a Contributor''s deleted Conversation');
reset role;
create temp table written as select * from public.company_log;
${migration}
select is((select count(*)::int from (select * from public.company_log except select * from written) changed),0,'the update changes no row already written');
select is((select count(*) from public.company_log),(select count(*) from written),'and takes none away');

set local role authenticated;
${erase(1)}
select is(${deleted},'Before After','the person who deleted reads both rows, the one from before the update too');
select is(${read},'${named(false)}','and every private row of their own Conversation');
${as('administrator')}
select is(${deleted},'Before After','an Administrator reads both rows');
select is(${read},'${named(false)}','and every private row of another''s Conversation');
${as('manager')}
select is(${deleted},null,'a Manager reads neither, the one from before the update included');
select is(${read},'${named(true)}','and of the private rows only the ones with no word of a Conversation, or written for Managers');
${as('other')}
select is(${deleted},null,'another Contributor reads neither');
select is(${read},null,'and none of the private rows');

-- A Manager's own Conversation, and one an Administrator deleted: each row is its deleter's and the Administrators'.
reset role;
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c4454000-0000-4000-8000-000000000003','${company}','${people.manager}','${agent}','Dina','s-4454-2'),
 ('c4454000-0000-4000-8000-000000000004','${company}','${people.manager}','${agent}','Dina','s-4454-3');
set local role authenticated;
${as('manager')}
select is(public.delete_conversation('${company}','c4454000-0000-4000-8000-000000000003','Own','s-4454-2'),true,'a Manager deletes their own Conversation');
${as('administrator')}
select is(public.delete_conversation('${company}','c4454000-0000-4000-8000-000000000004','Theirs','s-4454-3'),true,'an Administrator deletes a Manager''s Conversation');
${as('manager')}
select is(${deleted},'Own','the Manager reads the row of what they deleted, and no other');
${as('administrator')}
select is(${deleted},'Before After Own Theirs','an Administrator reads all four');
reset role;
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
