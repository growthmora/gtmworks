import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #4434: an install updated to this release moves each stored side panel view still on the old default (by day, one line) to
// by status on two lines, once, and leaves every other choice as it was. Run twice, it changes nothing more. The database
// this runs on already has the migration.
const migration=readFileSync('supabase/migrations/20270812044340_sidebar_view_by_status.sql','utf8');
const verify=readFileSync('supabase/migrations/20270812044340_sidebar_view_by_status.verify.sql','utf8').trim().replace(/;$/,'');
const company='10000000-0000-0000-0000-000000000001';
// One person a stored view: what is kept, and what it is to be after the update (null: the same).
/** @type {Record<string,[any,string|null]>} */
const views={
 default:[{conversations:{sort:'name',group:'day',then:'none',rows:'one',unread:true,agents:[],folded:[]},saved:[{id:'s',name:'Days',conversations:{group:'day',rows:'one'}}]},'status two name'],
 early:[{conversations:{sort:'activity',group:'day',agents:[]}},'status two activity'],
 person:[{conversations:{sort:'activity',group:'person',rows:'one'}},null],
 lines:[{conversations:{sort:'activity',group:'day',rows:'two'}},null],
 second:[{conversations:{sort:'activity',group:'day',then:'agent',rows:'one'}},null],
 reset:[{},null],
 sections:[{sections:{hidden:['agents']}},null],
};
// The most a view may hold is 65,536 bytes: this one holds one less, so the longer word does not fit.
const full={conversations:{group:'day',rows:'one',agents:/** @type {string[]} */([]),people:/** @type {string[]} */([])}};
const room=()=>{ const text=JSON.stringify(full); return 65535-text.length-(text.match(/[,:]/g)?.length??0); };
for(const list of [full.conversations.agents,full.conversations.people]) while(list.length<200&&room()>4) list.push(String(list.length).padEnd(Math.min(200,room()-(list.length?4:2)),'x'));
if(room()!==0) throw new Error(`the full view leaves ${room()} bytes`);
views.full=[full,null];
const names=Object.keys(views); const idOf=name=>`d4434000-0000-0000-0000-00000000000${names.indexOf(name)}`;
const read=name=>`(select view::text||' '||revision from public.sidebar_views where person_id='${idOf(name)}')`;
const fullSize=`(select octet_length(view::text) from public.sidebar_views where person_id='${idOf('full')}')`;
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(${names.length+5});
insert into auth.users(id,email) values ${names.map(name=>`('${idOf(name)}','${name}-4434@example.com')`).join(',')};
insert into public.people(id,name) values ${names.map(name=>`('${idOf(name)}','${name}')`).join(',')} on conflict (id) do nothing;
insert into public.sidebar_views(person_id,company_id,view,revision) values ${names.map(name=>`('${idOf(name)}','${company}','${JSON.stringify(views[name][0])}',3)`).join(',')};
select is(${fullSize},65535,'the full view is one byte under the most a view may hold');
create temp table before as select person_id,view,revision from public.sidebar_views;
${migration}
${names.map(name=>views[name][1]
 ?`select is((select concat_ws(' ',view#>>'{conversations,group}',view#>>'{conversations,rows}',view#>>'{conversations,sort}',revision) from public.sidebar_views where person_id='${idOf(name)}'),'${views[name][1]} 4','${name}: moved, its other choices kept');`
 :`select is(${read(name)},(select view::text||' '||revision from before where person_id='${idOf(name)}'),'${name}: left as it was');`).join('\n')}
select is((select view#>>'{saved,0,conversations,group}' from public.sidebar_views where person_id='${idOf('default')}'),'day','a saved view keeps what it was saved with');
create temp table after as select person_id,view,revision from public.sidebar_views;
${migration}
select is((select count(*)::int from public.sidebar_views v join after a using (person_id) where v.view is distinct from a.view or v.revision<>a.revision),0,'run twice, it changes nothing');
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes');
select is((select count(*)::int from after),(select count(*)::int from before),'no view is lost');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
