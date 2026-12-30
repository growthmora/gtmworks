import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServingWithTaskWindow as engineServing } from './engine-records.mjs';
import { changeCompanyCard } from '../lib/company-card-edit.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';

// Spec #831 (#837): a person changes a Task after it is made, on the Company's Engine's own board: its title and its
// description, one to-do of it ticked, its column and the Task it waits for.
// Each change writes only its own field, and a title or description changed by someone else since the person read it is
// not overwritten. A drop the Engine does not take leaves the Task where it was, with why.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000002';
// The reader's session: the Agents they see, their Role (members), and gtmworks's row beside a Card (kanban_cards),
// whose writes are kept; a row shows a Card with no Agent to a reader below Owner (#912).
function reader({role='owner'}={}) {
 const rows=/** @type {any[]} */([]);
 const db={rows,rpc:async name=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  if(table==='people') { const who={select:()=>who,eq:()=>who,maybeSingle:async()=>({data:{name:'Omar Hale'},error:null})}; return who; }
  if(table==='members') { const member={select:()=>member,eq:()=>member,is:()=>member,maybeSingle:async()=>({data:role?{role}:null,error:null})}; return member; }
  assert.equal(table,'kanban_cards');
  const where={}; let change=null; let listing=false;
  const chain={update:value=>{ change=value; return chain; },eq:(field,value)=>{ where[field]=value; return chain; },
   // The board's read of every row (lib/company-board.mjs cardRows), or a written row's id after an update.
   select:()=>{ if(change) return chain.written(); listing=true; return chain; },
   then:(done,failed)=>Promise.resolve(listing?{data:rows.filter(row=>row.company_id===where.company_id).map(row=>({task_id:row.task_id})),error:null}:{data:null,error:{message:'unexpected'}}).then(done,failed),
   written:async()=>{ const found=rows.filter(row=>row.company_id===where.company_id&&row.task_id===where.task_id); for(const row of found) Object.assign(row,change); return {data:found.map(row=>({task_id:row.task_id})),error:null}; },
   insert:async value=>{ if(rows.some(row=>row.company_id===value.company_id&&row.task_id===value.task_id)) return {error:{code:'23505'}}; rows.push({...value}); return {error:null}; }};
  return chain;
 }};
 return db;
}
const change=(db,card,what)=>changeCompanyCard(db,{company,person:omar,card,change:what});

test('a new title or description changes the Card on the Engine and nothing else of it', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',body:'- [ ] Draft the copy',status:'todo'}).id;
  const db=reader();
  assert.deepEqual(await change(db,id,{title:'  December ad copy ',was:'December ads'}),{state:'changed'});
  assert.equal(kanban.tasks[0].title,'December ad copy');
  assert.equal(kanban.tasks[0].body,'- [ ] Draft the copy');
  assert.deepEqual(await change(db,id,{description:'- [ ] Draft the copy\n- [ ] Send it',was:'- [ ] Draft the copy'}),{state:'changed'});
  assert.equal(kanban.tasks[0].body,'- [ ] Draft the copy\n- [ ] Send it');
  assert.equal(kanban.tasks[0].title,'December ad copy');
  // Only the field changed is sent: a rename never writes the body, a description never the title.
  const edits=fake.settings.managementRequests.filter(request=>request.method==='POST'&&String(request.path).startsWith('/api/plugins/gtmworks/card-edits'))
   .map(request=>Object.keys(request.body).filter(key=>key==='title'||key==='body'));
  assert.deepEqual(edits,[['title'],['body']]);
  // A title must have words.
  assert.deepEqual(await change(db,id,{title:'   ',was:'December ad copy'}),{state:'invalid'});
 } finally { await fake.close(); }
});

test('a second person\'s save over a title or description changed since they read it is refused, not written over', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',body:'Three ads.',status:'todo'}).id;
  const [first,second]=[reader(),reader()];
  // Both read the Card; the first renames it and the second then edits the description: both changes stay.
  assert.deepEqual(await change(first,id,{title:'December ad copy',was:'December ads'}),{state:'changed'});
  assert.deepEqual(await change(second,id,{description:'Three ads for the new course.',was:'Three ads.'}),{state:'changed'});
  assert.equal(kanban.tasks[0].title,'December ad copy');
  assert.equal(kanban.tasks[0].body,'Three ads for the new course.');
  // The second then renames it from what they read before the first's rename: refused, the first's title stays.
  assert.deepEqual(await change(second,id,{title:'Ads',was:'December ads'}),{state:'stale'});
  assert.deepEqual(await change(second,id,{description:'Two ads.',was:'Three ads.'}),{state:'stale'});
  assert.equal(kanban.tasks[0].title,'December ad copy');
  assert.equal(kanban.tasks[0].body,'Three ads for the new course.');
 } finally { await fake.close(); }
});

test('ticking a to-do changes only that line, even after another person changed another line', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',body:'- [ ] Draft the copy\n- [ ] Send it',status:'running',assignee:profileOf(ads)}).id;
  const db=reader();
  // The Agent ticked the first line meanwhile and added a note; the person ticks the second.
  kanban.tasks[0].body='- [x] Draft the copy\n- [ ] Send it\nNote from Ads.';
  assert.deepEqual(await change(db,id,{tick:{index:1,text:'Send it',done:true}}),{state:'changed'});
  assert.equal(kanban.tasks[0].body,'- [x] Draft the copy\n- [x] Send it\nNote from Ads.');
  // A to-do renamed since it was read is not ticked blind.
  assert.deepEqual(await change(db,id,{tick:{index:0,text:'Draft copy',done:false}}),{state:'stale'});
  assert.equal(kanban.tasks[0].body,'- [x] Draft the copy\n- [x] Send it\nNote from Ads.');
 } finally { await fake.close(); }
});

test('to-dos ticked one right after another are all ticked, by one person or two (#4209)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const names=['Draft the copy','Pick the picture','Send it','Post it'];
  const id=kanban.task({title:'December ads',body:names.map(name=>`- [ ] ${name}`).join('\n'),status:'running',assignee:profileOf(ads)}).id;
  const [one,two]=[reader(),reader()];
  // Every tick is on its way before the first is saved, as fast presses are: each is put on the description the others left.
  const answers=await Promise.all(names.map((text,index)=>change(index%2?two:one,id,{tick:{index,text,done:true}})));
  assert.deepEqual(answers,names.map(()=>({state:'changed'})));
  assert.equal(kanban.tasks[0].body,names.map(name=>`- [x] ${name}`).join('\n'));
 } finally { await fake.close(); }
});

test('a drop asks the Engine for its own column: leaving Review reopens, Blocked or Scheduled to Ready unblocks, and In progress is never asked', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const db=reader();
  const id=kanban.task({title:'December ads',status:'todo'}).id;
  assert.deepEqual(await change(db,id,{column:'triage'}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'triage');
  assert.deepEqual(await change(db,id,{column:'ready'}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'ready');
  // A Task is completed with a line of evidence, which names the person who moved it.
  assert.deepEqual(await change(db,id,{column:'done'}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'done');
  assert.equal(kanban.runs.filter(run=>run.task_id===id).at(-1)?.summary,'Moved to Done by Omar Hale');
  // The same line under their name, without which the Activity names the Agent (#2984): an Agent may copy the summary.
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===id).map(comment=>[comment.author,comment.body]),[['Omar Hale','Moved to Done by Omar Hale']]);
  // A done Task goes back to Ready, which the Engine takes.
  assert.deepEqual(await change(db,id,{column:'ready'}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'ready');
  // The Engine sets Running itself: the workflow takes no person's move there, and the Engine is not asked.
  const patches=()=>fake.settings.managementRequests.filter(request=>request.method==='PATCH').length;
  const before=patches();
  assert.deepEqual(await change(db,id,{column:'running'}),{state:'refused',why:'engine'});
  assert.equal(patches(),before);
  assert.deepEqual(await change(db,id,{column:'archived'}),{state:'invalid'});
  // The Engine's own refusal: a Task that waits for an open Task is not ready, and stays where it was.
  const first=kanban.task({title:'Course page',status:'todo'}).id;
  const then=kanban.task({title:'Launch email',status:'todo'}).id;
  kanban.link(first,then);
  assert.deepEqual(await change(db,then,{column:'ready'}),{state:'refused',why:'waits'});
  assert.equal(kanban.tasks.find(task=>task.id===then).status,'todo');
  // A move the workflow does take stays the Engine's: Blocked to Ready unblocks.
  const lonely=kanban.task({title:'Blocked report',status:'blocked'}).id;
  assert.deepEqual(await change(db,lonely,{column:'ready'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===lonely).status,'ready');
  const parked=kanban.task({title:'Parked report',status:'scheduled'}).id;
  assert.deepEqual(await change(db,parked,{column:'ready'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===parked).status,'ready');
  // Leaving Review reopens it, as Hermes does.
  kanban.move(id,'review');
  assert.deepEqual(await change(db,id,{column:'ready'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===id).status,'ready');
  // The Engine's delete is never asked for.
  assert.ok(!fake.settings.managementRequests.some(request=>request.method==='DELETE'&&String(request.path).startsWith('/api/plugins/kanban/tasks')));
 } finally { await fake.close(); }
});

test('a Card set to wait for another stays out of the dispatcher\'s reach until the first is done, then starts', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const db=reader();
  const first=kanban.task({title:'Course page',status:'todo'}).id;
  const then=kanban.task({title:'Launch email',status:'ready',assignee:profileOf(ads)}).id;
  assert.deepEqual(await change(db,then,{waitFor:first}),{state:'changed'});
  const status=id=>kanban.tasks.find(task=>task.id===id).status;
  assert.equal(status(then),'todo');
  kanban.dispatch();
  assert.equal(status(then),'todo','the dispatcher passes it by');
  // The first is done by a person's drop: the Engine promotes the second and gtmworks asks for a tick, so it starts.
  assert.deepEqual(await change(db,first,{column:'done'}),{state:'changed'});
  assert.equal(status(then),'running');
  // A Card cannot wait for itself, for a Card that waits for it, or for one of an Agent the reader does not see.
  const other=kanban.task({title:'Follow-up',status:'todo'}).id;
  assert.deepEqual(await change(db,other,{waitFor:other}),{state:'invalid'});
  assert.deepEqual(await change(db,other,{waitFor:then}),{state:'changed'});
  assert.deepEqual(await change(db,then,{waitFor:other}),{state:'refused',why:'link'});
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await change(db,other,{waitFor:hidden}),{state:'missing'});
  // It stops waiting: with nothing else open it is ready.
  assert.deepEqual(await change(db,other,{stopWaitingFor:then}),{state:'changed'});
  assert.equal(status(other),'ready');
 } finally { await fake.close(); }
});

test('a Card with no Agent the board would not show the reader is not theirs to change or to wait for; an Administrator changes it (#912)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const bare=kanban.task({title:'Held by a restore',status:'scheduled'}).id;
  const kept=kanban.task({title:'Made by Mona',status:'todo'}).id;
  const member=reader({role:'contributor'});
  member.rows.push({company_id:company,task_id:kept});
  const as=(db,who,card,what)=>changeCompanyCard(db,{company,person:who,card,change:what});
  assert.deepEqual(await as(member,mona,bare,{title:'Renamed',was:'Held by a restore'}),{state:'missing'});
  assert.deepEqual(await as(member,mona,bare,{column:'done'}),{state:'missing'});
  assert.deepEqual(await as(member,mona,kept,{waitFor:bare}),{state:'missing'});
  assert.equal(kanban.tasks.find(task=>task.id===bare).title,'Held by a restore');
  assert.deepEqual(kanban.links,[]);
  assert.ok(!member.rows.some(row=>row.task_id===bare));
  assert.deepEqual(await as(member,mona,kept,{title:'Mine now',was:'Made by Mona'}),{state:'changed'});
  assert.deepEqual(await as(reader(),omar,bare,{title:'Renamed',was:'Held by a restore'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===bare).title,'Renamed');
 } finally { await fake.close(); }
});

// #1162 (spec #1050): a person changes a Card's Business line. The change is one of the Company's lines or Whole
// Company (null), never a typed name; gtmworks asks its plugin's route to set the Engine's tenant and leave the counted
// comment, naming the person. A Card under a name that is not a line is moved under a line the same way. The Engine logs
// it as an edit of the Card, as any other change of it.
const space=`cs-${company.replaceAll('-','')}`;
const lines=[{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'},{slug:'courses',name:'Offline courses',description:'Workshops in Cairo.'}];
const withLines=async fake=>{
 assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
 fake.settings.skills.get(space).set('business-lines',businessLinesSkill(lines));
};

test('a Card\'s line changes to another line and to Whole Company, each change one counted comment that names the person', async () => {
 const fake=await engineServing(company);
 try {
  await withLines(fake);
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'January offer',status:'todo',tenant:'pq-learning'}).id;
  const db=reader();
  const comments=()=>kanban.comments.filter(one=>one.task_id===id).map(one=>[one.author,one.body]);
  assert.deepEqual(await change(db,id,{line:'courses'}),{state:'changed'});
  assert.equal(kanban.tasks[0].tenant,'courses');
  assert.deepEqual(await change(db,id,{line:null}),{state:'changed'});
  assert.equal(kanban.tasks[0].tenant,null);
  assert.deepEqual(comments(),[['gtmworks','Line changed: pq-learning -> courses, by Omar Hale'],['gtmworks','Line changed: courses -> none, by Omar Hale']]);
  // The line the Card already has changes nothing and leaves no comment, and says it changed nothing (#2138).
  assert.deepEqual(await change(db,id,{line:null}),{state:'changed',same:true});
  assert.equal(comments().length,2);
  // The Engine logs each change as an edit of the Card.
  assert.equal(kanban.events.filter(event=>event.task_id===id&&event.kind==='edited').length,2);
 } finally { await fake.close(); }
});

test('a Card under a name that is not a line is moved under a line, and a typed name or a hidden Card is refused', async () => {
 const fake=await engineServing(company);
 try {
  await withLines(fake);
  const kanban=fake.settings.kanban;
  const old=kanban.task({title:'Spring launch ads',status:'todo',tenant:'Spring launch'}).id;
  const db=reader();
  assert.deepEqual(await change(db,old,{line:'pq-learning'}),{state:'changed'});
  assert.equal(kanban.tasks[0].tenant,'pq-learning');
  assert.deepEqual(kanban.comments.filter(one=>one.task_id===old).map(one=>one.body),['Line changed: Spring launch -> pq-learning, by Omar Hale']);
  // Only one of the Company's lines or Whole Company: a typed name, a slug no line has or an old name is refused.
  for(const line of ['Spring launch','webinars','',42,undefined]) assert.deepEqual(await change(db,old,{line}),{state:'invalid'});
  assert.equal(kanban.tasks[0].tenant,'pq-learning');
  // A Card of an Agent hidden from the reader is not theirs to change.
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  assert.deepEqual(await change(db,hidden,{line:'courses'}),{state:'missing'});
  assert.equal(kanban.tasks.find(task=>task.id===hidden).tenant,null);
  assert.equal(kanban.comments.length,1);
 } finally { await fake.close(); }
});

// #2158: the Task window changes what Hermes's drawer lets a person change. Its priority and model override are the
// Engine's own fields, one write each; a child link is the Engine's link, and Complete sends the summary the Engine keeps
// as the Task's result. A Task of an Agent hidden from the reader is not theirs to change, as any other field is not.
test('a Task\'s priority and model are changed on the Engine, each on its own', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',status:'todo'}).id;
  const db=reader();
  assert.deepEqual(await change(db,id,{priority:5}),{state:'changed'});
  assert.equal(kanban.tasks[0].priority,5);
  assert.deepEqual(await change(db,id,{priority:-2}),{state:'changed'});
  assert.equal(kanban.tasks[0].priority,-2);
  assert.deepEqual(await change(db,id,{priority:1.5}),{state:'invalid'});
  assert.deepEqual(await change(db,id,{priority:'high'}),{state:'invalid'});
  assert.equal(kanban.tasks[0].priority,-2);
  // The model is the Engine's provider/model pair, and clearing it is the Engine's own clear.
  assert.deepEqual(await change(db,id,{model:{provider:'openrouter',model:'fake-model'}}),{state:'changed'});
  assert.deepEqual([kanban.tasks[0].model_override,kanban.tasks[0].provider_override],['fake-model','openrouter']);
  assert.deepEqual(await change(db,id,{model:null}),{state:'changed'});
  assert.deepEqual([kanban.tasks[0].model_override,kanban.tasks[0].provider_override],[null,null]);
  assert.deepEqual(await change(db,id,{model:{provider:'openrouter',model:''}}),{state:'invalid'});
  // Each write is attributed to the person in the Task's comments, as a comment and a review are.
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===id).map(comment=>[comment.author,comment.body]),[
   ['Omar Hale','Priority changed to 5 by Omar Hale'],['Omar Hale','Priority changed to -2 by Omar Hale'],
   ['Omar Hale','Model changed to openrouter: fake-model by Omar Hale'],['Omar Hale','Model cleared by Omar Hale']]);
  // Each write sends one field only, and its Engine event names it.
  const sent=fake.settings.managementRequests.filter(request=>request.method==='PATCH').map(request=>Object.keys(request.body).sort());
  assert.deepEqual(sent,[['priority'],['priority'],['model_override','provider_override'],['clear_model_override']]);
  assert.deepEqual(kanban.events.filter(event=>event.task_id===id&&event.kind==='reprioritized').map(event=>event.payload.priority),[5,-2]);
  assert.ok(kanban.events.some(event=>event.task_id===id&&event.kind==='model_override_set'));
 } finally { await fake.close(); }
});

test('a child link is added and removed on the Engine, and a Task of an Agent hidden from the reader is not theirs to change', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const parent=kanban.task({title:'Launch the course',status:'ready'}).id;
  const child=kanban.task({title:'Write the email',status:'todo'}).id;
  const db=reader();
  assert.deepEqual(await change(db,parent,{child}),{state:'changed'});
  assert.deepEqual(kanban.links,[{parent_id:parent,child_id:child}]);
  assert.equal(kanban.tasks.find(task=>task.id===child).status,'todo');
  assert.deepEqual(await change(db,parent,{stopChild:child}),{state:'changed'});
  assert.deepEqual(kanban.links,[]);
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===parent).map(comment=>[comment.author,comment.body]),[
   ['Omar Hale',`Child linked: ${child} by Omar Hale`],['Omar Hale',`Child unlinked: ${child} by Omar Hale`]]);
  assert.deepEqual(await change(db,parent,{child:parent}),{state:'invalid'});
  const hidden=kanban.task({title:'Seo keywords',status:'todo',assignee:profileOf(seo)}).id;
  assert.deepEqual(await change(db,parent,{child:hidden}),{state:'missing'});
  assert.deepEqual(await change(db,hidden,{priority:3}),{state:'missing'});
  assert.deepEqual(await change(db,hidden,{model:{provider:'openrouter',model:'fake-model'}}),{state:'missing'});
  assert.deepEqual(kanban.links,[]);
 } finally { await fake.close(); }
});

test('Complete sends the person\'s completion summary, which the Engine keeps as the Task\'s result', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Course launch',status:'ready',assignee:profileOf(ads)}).id;
  assert.deepEqual(await change(reader(),id,{column:'done',summary:'Launched the course, 42 sign-ups.'}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'done');
  assert.equal(kanban.tasks[0].result,'Launched the course, 42 sign-ups.');
  assert.equal(kanban.runs.filter(run=>run.task_id===id).at(-1)?.summary,'Moved to Done by Omar Hale\n\nLaunched the course, 42 sign-ups.');
  // An empty summary still completes with the line naming the person, as a drop does.
  const other=kanban.task({title:'Weekly report',status:'ready'}).id;
  assert.deepEqual(await change(reader(),other,{column:'done'}),{state:'changed'});
  assert.equal(kanban.runs.filter(run=>run.task_id===other).at(-1)?.summary,'Moved to Done by Omar Hale');
 } finally { await fake.close(); }
});

// #2660: a completion the Engine made but whose answer was lost is read back from the Engine, so it is told as made (and
// its caller logs it once), never as a failure whose retry then finds the Task "already there". Only this request's own
// completion counts: a Task another person completed meanwhile, or a column a status alone reaches, stays a failure.
test('a move to Done whose answer is lost is read back and told as made only when the Engine holds this completion', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const done=kanban.task({title:'Course launch',status:'ready',assignee:profileOf(ads)}).id;
  kanban.loseAnswer=(id,body)=>id===done&&body.status==='done';
  const ticks=kanban.ticks;
  assert.deepEqual(await change(reader(),done,{column:'done',summary:'42 sign-ups.'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===done).status,'done');
  // The Done that went through still frees the Cards waiting for it.
  assert.ok(kanban.ticks>ticks);
  // Sent again, it is where it was asked to go: no second move, and no act to log.
  assert.deepEqual(await change(reader(),done,{column:'done',summary:'42 sign-ups.'}),{state:'changed',same:true});
  // Another column has no line of who moved it: a lost answer there stays a failure.
  const blocked=kanban.task({title:'Weekly report',status:'ready'}).id;
  kanban.loseAnswer=(id,body)=>id===blocked&&body.status==='blocked';
  assert.deepEqual(await change(reader(),blocked,{column:'blocked'}),{state:'unreachable'});
  // A completion that did not reach the Engine, while another person completed the Task: not this request's act.
  const raced=kanban.task({title:'Ads numbers',status:'ready'}).id;
  fake.settings.managedFail=(method,path)=>{
   if(method!=='PATCH'||!path.startsWith(`/api/plugins/kanban/tasks/${raced}`)) return null;
   const task=kanban.tasks.find(found=>found.id===raced); task.status='done'; kanban.run(raced,{status:'done',outcome:'completed',summary:'Moved to Done by Mona',ended_at:9});
   return 502;
  };
  assert.deepEqual(await change(reader(),raced,{column:'done'}),{state:'unreachable'});
  // One that did not reach the Engine at all: the read back finds the Task where it was.
  const stuck=kanban.task({title:'Course page',status:'ready'}).id;
  fake.settings.managedFail=(method,path)=>method==='PATCH'&&path.startsWith(`/api/plugins/kanban/tasks/${stuck}`)?502:null;
  assert.deepEqual(await change(reader(),stuck,{column:'done'}),{state:'unreachable'});
  assert.equal(kanban.tasks.find(task=>task.id===stuck).status,'ready');
 } finally { await fake.close(); }
});

// #2158: a status the Task window's action row asks for names the person in the Task's comments; a board drop keeps its
// own, as it did before the window's acts.
test('a status the Task window moves is attributed to the person, and a board drop is not', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Launch the course',status:'ready'}).id;
  const db=reader();
  assert.deepEqual(await change(db,id,{column:'blocked',fromWindow:true}),{state:'changed'});
  assert.equal(kanban.tasks[0].status,'blocked');
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===id).map(comment=>[comment.author,comment.body]),[
   ['Omar Hale','Status changed to blocked by Omar Hale']]);
  const dropped=kanban.task({title:'Dropped by the board',status:'ready'}).id;
  assert.deepEqual(await change(db,dropped,{column:'triage'}),{state:'changed'});
  assert.equal(kanban.tasks.find(task=>task.id===dropped).status,'triage');
  assert.deepEqual(kanban.comments.filter(comment=>comment.task_id===dropped),[]);
 } finally { await fake.close(); }
});

// A move names the column the person saw the Task in: one its Agent finished since is not reopened by a move picked from
// the old view, and a completion's note that was not added is not told as made.
test('a column move from a view of the board that has moved on is refused, not made over it', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',status:'ready',assignee:profileOf(ads)}).id;
  const task=kanban.tasks[0];
  // The Agent finished it after the person's page drew it in Ready.
  task.status='done';
  assert.deepEqual(await change(reader(),id,{column:'todo',was:'ready'}),{state:'stale'});
  assert.deepEqual(await change(reader(),id,{column:'done',was:'ready',summary:'42 sign-ups.'}),{state:'stale'});
  assert.equal(task.status,'done');
  // Already where it was asked to go, with nothing to add: no act, and nothing to refuse.
  assert.deepEqual(await change(reader(),id,{column:'done',was:'ready'}),{state:'changed',same:true});
  // Picked from what the Task shows now, the move is made.
  assert.deepEqual(await change(reader(),id,{column:'ready',was:'done'}),{state:'changed'});
  // The dispatcher starts a ready Task that has an Agent.
  assert.equal(task.status,'running');
 } finally { await fake.close(); }
});

// An Undo names where the dispatcher alone may have carried the Task since the person's move.
test('an Undo is made on a Task the dispatcher has started since, and never stops one to put it back in Ready', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',status:'ready',assignee:profileOf(ads)}).id;
  const task=kanban.tasks[0];
  task.status='running';
  // Back to Ready, where it came from: it is at work already, and stays so.
  assert.deepEqual(await change(reader(),id,{column:'ready',was:['todo','ready','running']}),{state:'changed',same:true});
  assert.equal(task.status,'running');
  assert.deepEqual(await change(reader(),id,{column:'todo',was:['ready','running']}),{state:'changed'});
  assert.equal(task.status,'todo');
  // Finished since: an Undo does not walk over it.
  task.status='done';
  assert.deepEqual(await change(reader(),id,{column:'todo',was:['ready','running']}),{state:'stale'});
 } finally { await fake.close(); }
});
