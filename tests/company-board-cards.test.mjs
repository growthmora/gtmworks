import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { assignCompanyCard, makeCompanyCard as makeAs } from '../lib/company-board-cards.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// #912: a Task's Assignee reaches a Task by its id as the board shows it. A Task with no Agent is the reader's to give
// only by the board's rule (lib/company-board.mjs shownWithoutAgent): an Administrator's always, anyone else's only
// beside gtmworks's row; for the rest it is missing, as on their board, and nothing is written (ADR 0050 item 5).
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const [omar,mona]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
// The reader's session, Seo among the Company's profiles but hidden from them: their Role (members) and gtmworks's rows
// beside the Cards (kanban_cards), whose writes are kept.
// The Activity log row is the server's own write (service role): the test's database stands in for both the maker's session
// and the server's client, and records the one call.
const makeCompanyCard=(db,card)=>makeAs(db,card,{store:db});
function reader({role='owner',rows=[]}={}) {
 const kept=rows.map(task_id=>({company_id:company,task_id})); const logged=[];
 return {kept,logged,rpc:async(name,...args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='log_kanban_card_made') { logged.push(args[0]); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  if(table==='members') {
   const list={data:[{person_id:omar,role,people:{name:'Omar Hale'}}],error:null};
   const member={select:()=>member,eq:()=>member,is:()=>member,maybeSingle:async()=>({data:{role},error:null}),then:(done,failed)=>Promise.resolve(list).then(done,failed)};
   return member;
  }
  assert.equal(table,'kanban_cards');
  const where={}; let change=null;
  const chain={update:value=>{ change=value; return chain; },eq:(field,value)=>{ where[field]=value; return chain; },
   select:()=>change?chain.written():chain,
   then:(done,failed)=>Promise.resolve({data:kept.filter(row=>row.company_id===where.company_id).map(row=>({task_id:row.task_id})),error:null}).then(done,failed),
   written:async()=>{ const found=kept.filter(row=>row.company_id===where.company_id&&row.task_id===where.task_id); for(const row of found) Object.assign(row,change); return {data:found.map(row=>({task_id:row.task_id})),error:null}; },
   maybeSingle:async()=>({data:kept.find(row=>row.company_id===where.company_id&&row.task_id===where.task_id)??null,error:null}),
   // A second row for one Card is the table's primary key refusing it (23505).
   insert:async value=>{ if(kept.some(row=>row.company_id===value.company_id&&row.task_id===value.task_id)) return {error:{code:'23505',message:'duplicate key'}};
    kept.push({...value}); return {error:null}; }};
  return chain;
 }};
}

test('a Task with no Agent the board would not show the reader is not theirs to give; beside its row it is, and an Administrator\'s always (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'scheduled'}).id;
  const given=kanban.task({title:'Made by Mona',status:'todo'}).id;
  // A Task Seo once had, its Agent taken away: its row is no leave.
  const was=kanban.task({title:'Seo keywords',status:'todo',assignee:profileOf(seo)}).id;
  kanban.tasks.find(task=>task.id===was).assignee=null;
  const member=reader({role:'contributor',rows:[given,was]});
  const before=kanban.patches.length;
  for(const card of [bare,was]) assert.deepEqual(await assignCompanyCard(member,{company,me:mona,card,assignee:`agent:${ads}`}),{state:'missing'});
  assert.equal(kanban.patches.length,before,'nothing reached the Engine');
  assert.ok(!member.kept.some(row=>row.task_id===bare));
  assert.deepEqual(await assignCompanyCard(member,{company,me:mona,card:given,assignee:`agent:${ads}`}),{state:'assigned'});
  assert.equal(kanban.tasks.find(task=>task.id===given).assignee,profileOf(ads));
  const admin=reader();
  assert.deepEqual(await assignCompanyCard(admin,{company,me:omar,card:bare,assignee:`agent:${ads}`}),{state:'assigned'});
  assert.equal(kanban.tasks.find(task=>task.id===bare).assignee,profileOf(ads));
 } finally { await fake.close(); }
});

// #1161 (spec #1050): New card names a Card's Business line by its slug, the Engine's `tenant`; Whole Company sends none.
// A slug that is not one of the Company's lines, as its business-lines Skill reads now, is refused before anything
// reaches the Engine: a typed name, a line removed meanwhile, or any line of a Company that has none.
test('a Card made under a line carries its slug as its tenant, Whole Company none, and a name that is not a line is refused (#1161)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const make=(line,title='A card')=>makeCompanyCard(reader(),{company,person:omar,key:crypto.randomUUID(),title,description:'',assignee:'',line});
  // No shared space yet, so no line: any slug is refused, Whole Company is made.
  assert.deepEqual(await make('pq-learning'),{state:'lineInvalid'});
  assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
  fake.settings.skills.get(`cs-${company.replaceAll('-','')}`).set('business-lines',businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'}]));
  const tenantOf=async made=>{ assert.equal(made.state,'made'); return kanban.tasks.find(task=>task.id===made.id).tenant??null; };
  assert.equal(await tenantOf(await make('pq-learning','Platform reel')),'pq-learning');
  assert.equal(await tenantOf(await make('','Odoo invoices')),null);
  assert.equal(await tenantOf(await make(undefined,'Shared page')),null);
  const before=kanban.tasks.length;
  for(const line of ['PQ Learning','Spring launch','courses','pq-learning ',42]) assert.deepEqual(await make(line),{state:line===42?'invalid':'lineInvalid'},String(line));
  assert.equal(kanban.tasks.length,before,'nothing was made on the Engine');
 } finally { await fake.close(); }
});

// #2157 (spec #2118): New Task sends every field Hermes's create form asks, as its own form sends it: a priority, the
// skills, a workspace and its path, the one parent Task, triage, and goal mode with its turn limit. A Member is no Task's
// Assignee, an Agent the reader does not see is refused, and a parent they may not see is refused before the Engine is
// asked; the Activity log row is written under the maker's name by log_kanban_card_made.
test('a Task made the way Hermes asks reaches the Engine with every field, and a Member, an unseen Agent or a hidden parent is refused (#2157)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const parent=kanban.task({title:'The Ramadan plan',status:'ready'}).id;
  const db=reader();
  const key=crypto.randomUUID();
  const made=await makeCompanyCard(db,{company,person:omar,key,title:'December ad copy',assignee:`agent:${ads}`,priority:3,
   skills:['translation','github-code-review'],workspaceKind:'worktree',workspacePath:'/srv/repo',parents:[parent],triage:true,goalMode:true,goalMaxTurns:12,line:''});
  assert.equal(made.state,'made');
  const task=kanban.tasks.find(found=>found.id===/** @type {{id:string}} */(made).id);
  assert.deepEqual([task.status,task.assignee,task.priority,task.skills,task.workspace_kind,task.workspace_path,task.goal_mode,task.goal_max_turns],
   ['triage',profileOf(ads),3,['translation','github-code-review'],'worktree','/srv/repo',true,12]);
  assert.deepEqual(kanban.links.filter(link=>link.child_id===task.id),[{parent_id:parent,child_id:task.id}]);
  assert.deepEqual(db.kept.filter(row=>row.task_id===task.id),[{company_id:company,board:'default',task_id:task.id,made_by:omar}]);
  // The Activity log row is written by the server's own client from the Engine's answer (its title, its status, the Agent),
  // under the signed-in maker, and the maker's own session is never the one that writes it.
  assert.deepEqual(db.logged.filter(row=>row.task===task.id),[{c:company,maker:omar,task:task.id,title:'December ad copy',placed:'triage',agent:ads,board:'default'}]);
  const asked=[]; const session={...db,rpc:async(name,...args)=>{ asked.push(name); return db.rpc(name,...args); }};
  assert.equal((await makeAs(session,{company,person:omar,key:crypto.randomUUID(),title:'Session never logs',assignee:''},{store:null})).state,'notKept');
  assert.ok(!asked.includes('log_kanban_card_made'));
  // A retry that drops the parent is a different Task from the one the key made, and no link is changed.
  assert.deepEqual(await makeCompanyCard(db,{company,person:omar,key,title:'December ad copy',assignee:`agent:${ads}`,priority:3,
   skills:['translation','github-code-review'],workspaceKind:'worktree',workspacePath:'/srv/repo',triage:true,goalMode:true,goalMaxTurns:12,line:''}),{state:'alreadyMade',id:task.id});
  assert.deepEqual(kanban.links.filter(link=>link.child_id===task.id),[{parent_id:parent,child_id:task.id}]);
  // A Task an Outside assistant made names the assistant on that same row (#2138), and only then.
  const viaDb=reader();
  const viaMade=await makeCompanyCard(viaDb,{company,person:omar,key:crypto.randomUUID(),title:'From Claude',assignee:'',via:'Claude'});
  assert.deepEqual(viaDb.logged.map(row=>row.assistant),['Claude']);
  assert.equal(viaMade.state,'made');
  // A Task made on another board is logged with that board (#5283).
  kanban.makeBoard({slug:'launch',name:'Launch'});
  const launchDb=reader();
  assert.equal((await makeCompanyCard(launchDb,{company,person:omar,key:crypto.randomUUID(),title:'Launch post',assignee:'',board:'launch'})).state,'made');
  assert.deepEqual(launchDb.logged.map(row=>[row.title,row.board]),[['Launch post','launch']]);
  // The form's own defaults: a scratch workspace, no skills, no parent, goal mode off, and nothing but its title.
  const plain=await makeCompanyCard(db,{company,person:omar,key:crypto.randomUUID(),title:'Plain task',assignee:''});
  const bare=kanban.tasks.find(found=>found.id===/** @type {{id:string}} */(plain).id);
  assert.deepEqual([bare.status,bare.assignee,bare.priority,bare.skills,bare.workspace_kind,bare.workspace_path,bare.goal_mode,bare.goal_max_turns],
   ['ready',null,0,null,'scratch',null,false,null]);
  // A Member is no Task's Assignee (the form names an Agent only, so it is refused as invalid); an Agent the reader does not see is no Agent of theirs.
  const attempt={company,person:omar,title:'Not made'};
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:`member:${mona}`}),{state:'invalid'});
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:`agent:${seo}`}),{state:'assigneeInvalid'});
  // A parent Task of an Agent hidden from the reader is not on their board, so it is no parent.
  const hiddenParent=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:'',parents:[hiddenParent]}),{state:'parentInvalid'});
  assert.ok(!kanban.tasks.some(found=>found.title==='Not made'));
  // Numbers Hermes's form cannot send are refused before the Engine is asked.
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:'',priority:-1}),{state:'invalid'});
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:'',goalMode:true,goalMaxTurns:0}),{state:'invalid'});
  assert.deepEqual(await makeCompanyCard(db,{...attempt,key:crypto.randomUUID(),assignee:'',workspaceKind:'dir'}),{state:'invalid'});
 } finally { await fake.close(); }
});

// #1744: New task's request key is the Engine's idempotency key, as Hermes defines it: a retry with it answers the Task
// already made. The same fields again are that Task, made once; a retry that changed what the person typed (a title fixed
// after a lost answer, a description, an Agent or a line added) is refused with the first Task's id,
// and neither the Engine's task nor gtmworks's row takes the new fields.
test('a retry with the same key and fields is the one Card; a changed retry is cardAlreadyMade and changes nothing (#1744)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const db=reader();
  const key=crypto.randomUUID();
  const first={company,person:omar,key,title:'S3 run2 — typo titel',description:'',assignee:'',line:''};
  const made=await makeCompanyCard(db,first);
  assert.equal(made.state,'made');
  const id=/** @type {{id:string}} */(made).id;
  let count=kanban.tasks.length;
  assert.deepEqual(await makeCompanyCard(db,first),{state:'made',id});
  assert.deepEqual(await makeCompanyCard(db,{...first,title:'  S3 run2 — typo titel '}),{state:'made',id},'the title as it is kept');
  assert.equal(kanban.tasks.length,count,'no second Card');
  for(const changed of [{title:'S3 run2 — corrected title'},{description:'What matters: a reel of 30 seconds'},{assignee:`agent:${ads}`},{priority:4},{skills:['translation']},{workspaceKind:'worktree',workspacePath:'/srv/repo'},
   {goalMode:true,goalMaxTurns:12},{triage:true}]) {
   assert.deepEqual(await makeCompanyCard(db,{...first,...changed}),{state:'alreadyMade',id},JSON.stringify(changed));
  }
  // A goal sent again with no limit, then with the Engine's own of 250, is the same Task; with another it is not (#5582).
  const goal={...first,key:crypto.randomUUID(),title:'A goal',goalMode:true}; const same=await makeCompanyCard(db,goal);
  assert.equal(same.state,'made');
  assert.deepEqual(await makeCompanyCard(db,{...goal,goalMaxTurns:''}),same);
  assert.deepEqual(await makeCompanyCard(db,{...goal,goalMaxTurns:250}),same);
  assert.equal((await makeCompanyCard(db,{...goal,goalMaxTurns:20})).state,'alreadyMade');
  count++;
  // A Member is no Task's Assignee (ADR 0050 item 5): the write is refused before the Engine is asked.
  assert.deepEqual(await makeCompanyCard(db,{...first,key:crypto.randomUUID(),assignee:`member:${mona}`}),{state:'invalid'});
  assert.equal(kanban.tasks.length,count,'no second Card');
  // A parent added on the retry is a change too: the stored Task has none, and no link is made.
  const parent=kanban.task({title:'The plan',status:'ready'}).id;
  assert.deepEqual(await makeCompanyCard(db,{...first,parents:[parent]}),{state:'alreadyMade',id});
  assert.ok(!kanban.links.some(link=>link.child_id===id));
  const task=kanban.tasks.find(found=>found.id===id);
  assert.equal(task.title,'S3 run2 — typo titel');
  assert.ok(!task.body);
  assert.equal(task.assignee,null);
  assert.ok(!kanban.patches.some(patch=>patch.id===id),'the Engine\'s task is not edited');
  assert.deepEqual(db.kept.filter(row=>row.task_id===id),[{company_id:company,board:'default',task_id:id,made_by:omar}]);
  // A line chosen on the retry is a change too, and the Card keeps Whole Company.
  assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
  fake.settings.skills.get(`cs-${company.replaceAll('-','')}`).set('business-lines',businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'}]));
  assert.deepEqual(await makeCompanyCard(db,{...first,line:'pq-learning'}),{state:'alreadyMade',id});
  assert.equal(task.tenant??null,null);
  // A first request that made the Engine's task and ended before its row: a retry that changed the Card writes none of
  // its fields and keeps who made it.
  const lostRow={...first,key:crypto.randomUUID(),title:'Lost row'};
  const other=/** @type {{id:string}} */(await makeCompanyCard(db,lostRow)).id;
  db.kept.splice(db.kept.findIndex(row=>row.task_id===other),1);
  assert.deepEqual(await makeCompanyCard(db,{...lostRow,title:'Lost row, fixed'}),{state:'alreadyMade',id:other});
  assert.deepEqual(db.kept.filter(row=>row.task_id===other),[{company_id:company,board:'default',task_id:other,made_by:omar}]);
 } finally { await fake.close(); }
});

test('a Task is made with a model and a thinking level, and a wrong one is refused before the Engine is asked (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban; const db=reader(); const key=crypto.randomUUID();
  const card={company,person:omar,key,title:'December ad copy',description:'Three ads, one image each',assignee:'',model:'fake-model-pro',provider:'openrouter',effort:'high'};
  const made=await makeCompanyCard(db,card);
  assert.equal(made.state,'made');
  const task=kanban.tasks.find(found=>found.id===made.id);
  assert.deepEqual([task.body,task.model_override,task.provider_override,task.reasoning_effort,task.workspace_kind],['Three ads, one image each','fake-model-pro','openrouter','high','scratch']);
  // The same request again is the one Task; one that changed the model or the level says it was already made.
  assert.equal((await makeCompanyCard(db,card)).state,'made');
  assert.deepEqual(await makeCompanyCard(db,{...card,effort:'low'}),{state:'alreadyMade',id:made.id});
  assert.deepEqual(await makeCompanyCard(db,{...card,model:'fake-model'}),{state:'alreadyMade',id:made.id});
  const before=kanban.tasks.length;
  for(const wrong of [{effort:'loud'},{model:'x'.repeat(201)},{model:7},{provider:'openrouter',model:''}]) assert.equal((await makeCompanyCard(db,{...card,key:crypto.randomUUID(),...wrong})).state,'invalid',JSON.stringify(wrong));
  assert.equal(kanban.tasks.length,before);
 } finally { await fake.close(); }
});

// A board scoped to a Project gives a Task with no workspace named a worktree of it (kanban_db.py create_task), so what the
// form calls Temporary is sent as that.
test('a temporary Task on a board with a Project stays temporary (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.projects.push({id:'p_site',slug:'site',name:'The site',primary_path:'/work/site',icon:'',color:''});
  kanban.makeBoard({slug:'site',name:'Site',project_id:'p_site'});
  const made=await makeCompanyCard(reader(),{company,person:omar,key:crypto.randomUUID(),title:'A note',assignee:'',board:'site'});
  assert.equal(made.state,'made');
  assert.equal(kanban.on('site').tasks[0].workspace_kind,'scratch');
 } finally { await fake.close(); }
});

test('a Task the Engine says nothing will start says it waits, and never the Engine\'s words (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.noDispatcher='No gateway is running, so this ready task will not be picked up. Start one with: hermes gateway start (config /opt/data/config.yaml)';
  const make=assignee=>makeCompanyCard(reader(),{company,person:omar,key:crypto.randomUUID(),title:'December ad copy',assignee});
  // The tick gtmworks asks for right after may start it all the same, and then nothing waits.
  assert.equal((await make(`agent:${ads}`)).waits,undefined);
  kanban.dispatchOff=true;
  const made=await make(`agent:${ads}`);
  assert.deepEqual(made,{state:'made',id:made.id,waits:true});
  assert.equal((await make('')).waits,undefined,'a Task with no Agent is no news: the board says that itself');
 } finally { await fake.close(); }
});
