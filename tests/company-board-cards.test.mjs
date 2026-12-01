import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { assignCompanyCard, dateCompanyCard } from '../lib/company-board-cards.mjs';

// #912: a Card's Assignee and publishing date reach a Card by its id as the board shows it. A Card with no Agent is the
// reader's to give or date only by the board's rule (lib/company-board.mjs shownWithoutAgent): an Administrator's always,
// anyone else's only beside gtmworks's row; for the rest it is missing, as on their board, and nothing is written.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const [omar,mona]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
// The reader's session, Seo among the Company's profiles but hidden from them: their Role (members) and gtmworks's rows
// beside the Cards (kanban_cards), whose writes are kept.
function reader({role='owner',rows=[]}={}) {
 const kept=rows.map(task_id=>({company_id:company,task_id}));
 return {kept,rpc:async name=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  if(table==='members') { const member={select:()=>member,eq:()=>member,is:()=>member,maybeSingle:async()=>({data:{role},error:null})}; return member; }
  assert.equal(table,'kanban_cards');
  const where={}; let change=null;
  const chain={update:value=>{ change=value; return chain; },eq:(field,value)=>{ where[field]=value; return chain; },
   select:()=>change?chain.written():chain,
   then:(done,failed)=>Promise.resolve({data:kept.filter(row=>row.company_id===where.company_id).map(row=>({task_id:row.task_id})),error:null}).then(done,failed),
   written:async()=>{ const found=kept.filter(row=>row.company_id===where.company_id&&row.task_id===where.task_id); for(const row of found) Object.assign(row,change); return {data:found.map(row=>({task_id:row.task_id})),error:null}; },
   insert:async value=>{ kept.push({...value}); return {error:null}; }};
  return chain;
 }};
}

test('a Card with no Agent the board would not show the reader is not theirs to give or date; beside its row it is, and an Administrator\'s always (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'scheduled'}).id;
  const given=kanban.task({title:'Given to Mona',status:'todo'}).id;
  // A Card Seo once had, its Agent taken away: its row is no leave.
  const was=kanban.task({title:'Seo keywords',status:'todo',assignee:profileOf(seo)}).id;
  kanban.tasks.find(task=>task.id===was).assignee=null;
  const member=reader({role:'contributor',rows:[given,was]});
  const before=kanban.patches.length;
  for(const card of [bare,was]) {
   assert.deepEqual(await assignCompanyCard(member,{company,me:mona,card,assignee:`agent:${ads}`}),{state:'missing'});
   assert.deepEqual(await dateCompanyCard(member,{company,me:mona,card,publishOn:'2026-12-24'}),{state:'missing'});
  }
  assert.equal(kanban.patches.length,before,'nothing reached the Engine');
  assert.ok(!member.kept.some(row=>row.task_id===bare||'publish_on' in row));
  assert.deepEqual(await dateCompanyCard(member,{company,me:mona,card:given,publishOn:'2026-12-24'}),{state:'dated'});
  assert.deepEqual(await assignCompanyCard(member,{company,me:mona,card:given,assignee:`agent:${ads}`}),{state:'assigned'});
  assert.equal(kanban.tasks.find(task=>task.id===given).assignee,profileOf(ads));
  const admin=reader();
  assert.deepEqual(await assignCompanyCard(admin,{company,me:omar,card:bare,assignee:`agent:${ads}`}),{state:'assigned'});
  assert.equal(kanban.tasks.find(task=>task.id===bare).assignee,profileOf(ads));
  // A Card with an Agent is reached as before, by its Agent alone.
  assert.deepEqual(await dateCompanyCard(member,{company,me:mona,card:bare,publishOn:'2026-12-25'}),{state:'dated'});
 } finally { await fake.close(); }
});
