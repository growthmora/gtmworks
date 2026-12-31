import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { bulkCompanyCards } from '../lib/company-board-bulk.mjs';
import { archiveCompanyCards } from '../lib/company-board-archive.mjs';
import { whileCards } from '../lib/engine/board.mjs';

// Spec #2118 (#2160): a Member who may write acts on several Tasks at once, as the Engine's own bulk bar does. Each act is the
// Engine's own bulk route, asked once for the whole selection (`POST /tasks/bulk`), read through the Engine handle on the
// wire fake as the reader may see the board: a status the Engine's manual allow-list takes (the same refusal a single Task
// gets, and its own refusal of a Task waiting for an open one), a priority, an Agent (with "Stop running work first" for one at work),
// and an archive. A Task another Member's Agent works on, hidden from the reader, is left. Each Task that changed gets one
// line under the person's name. The Engine's delete is never asked.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const me='3a000000-0000-0000-0000-000000000001';
const reader=(seen=agents)=>({rpc:async name=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:seen,error:null};
 if(name==='log_board_task') return {data:null,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const answer=table==='kanban_cards'?[]:table==='members'?[{person_id:me,role:'owner',people:{name:'Omar Hale'}}]:null;
 const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer?{data:answer,error:null}:{data:null,error:{message:`unexpected ${table}`}}).then(done,failed)};
 return read;
}});
const act=(cards,what)=>{ const db=reader(); return bulkCompanyCards(db,{company,person:me,cards,act:what},{store:db}); };
const status=(fake,id)=>fake.settings.kanban.tasks.find(task=>task.id===id).status;
const asked=fake=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban/tasks/bulk')).map(request=>`${request.method} ${String(request.path).split('?')[0]}`);
const comments=(fake,id)=>fake.settings.kanban.comments.filter(row=>row.task_id===id).map(row=>`${row.author}: ${row.body}`);

test('a status set on several Tasks is one bulk call; each Task the Engine took has a line under the person, and the board reads them in the new column', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b,c]=['One','Two','Three'].map(title=>kanban.task({title,status:'todo',assignee:profileOf(ads)}).id);
  const moved=await act([a,b,c],{status:'ready'});
  assert.deepEqual(moved,{state:'done',changed:[a,b,c],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual(asked(fake),['POST /api/plugins/kanban/tasks/bulk']);
  assert.deepEqual(kanban.bulks.map(body=>({ids:body.ids,status:body.status})),[{ids:[a,b,c],status:'ready'}]);
  for(const id of [a,b,c]) assert.deepEqual(comments(fake,id),['Omar Hale: Status changed to ready by Omar Hale']);
  // They have an Agent, so the Engine's dispatcher is asked for one tick to start them at once: the board reads them at work.
  assert.equal(kanban.ticks,1);
  assert.deepEqual([status(fake,a),status(fake,b),status(fake,c)],['running','running','running']);
  const board=await readCompanyBoard(reader(),{company,me});
  assert.deepEqual(board.cards.filter(card=>[a,b,c].includes(card.id)).map(card=>card.column),['running','running','running']);
  // With no Agent a Task made ready waits for one, and no tick is asked.
  const loose=kanban.task({title:'Four',status:'todo'}).id;
  const owner=reader();
  assert.deepEqual(await bulkCompanyCards({...owner,from:table=>table==='kanban_cards'?{select:()=>{ const rows=Promise.resolve({data:[{task_id:loose,made_by:me}],error:null}); const read={eq:()=>read,then:(done,failed)=>rows.then(done,failed)}; return read; }}:owner.from(table)},{company,person:me,cards:[loose],act:{status:'ready'}}),{state:'done',changed:[loose],left:[],unnamed:[],unlogged:[]});
  assert.equal(status(fake,loose),'ready');
  assert.equal(kanban.ticks,1);
 } finally { await fake.close(); }
});

test('a Task the Engine\'s manual moves do not take there is refused as one Task is, a Task already there is left alone, and the rest move', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const running=kanban.task({title:'Meta campaign',status:'running',assignee:profileOf(ads)}).id;
  kanban.run(running,{profile:profileOf(ads)});
  const todo=kanban.task({title:'Email',status:'todo',assignee:profileOf(ads)}).id;
  const already=kanban.task({title:'Report',status:'blocked',assignee:profileOf(ads)}).id;
  // Into Blocked: the Engine takes a ready or running Task there, never one in Todo (the same refusal a single Task gets).
  const answer=await act([running,todo,already],{status:'blocked'});
  assert.deepEqual(answer,{state:'done',changed:[running],left:[{id:todo,why:'engine'}],unnamed:[],unlogged:[]});
  assert.deepEqual([status(fake,running),status(fake,todo),status(fake,already)],['blocked','todo','blocked']);
  // Only the Tasks that may move are sent; the others are asked of nobody.
  assert.deepEqual(kanban.bulks.map(body=>body.ids),[[running]]);
  assert.deepEqual(comments(fake,todo),[]);
  // Into Running is the dispatcher's alone, and an unknown column is refused before anything is asked.
  assert.deepEqual(await act([todo],{status:'running'}),{state:'done',changed:[],left:[{id:todo,why:'engine'}],unnamed:[],unlogged:[]});
  assert.deepEqual(await act([todo],{status:'nowhere'}),{state:'invalid'});
  assert.deepEqual(await act([todo],{status:'archived'}),{state:'invalid'});
  assert.deepEqual(kanban.bulks.map(body=>body.ids),[[running]]);
 } finally { await fake.close(); }
});

test('a Task waiting for an open one is not done, and the Engine\'s own refusal says it waits while the others complete with the summary', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const parent=kanban.task({title:'Brand book',status:'ready',assignee:profileOf(ads)}).id;
  const child=kanban.task({title:'Ad copy',status:'blocked',assignee:profileOf(ads)}).id;
  kanban.link(parent,child);
  const free=kanban.task({title:'Report',status:'ready',assignee:profileOf(ads)}).id;
  const answer=await act([child,free],{status:'done',summary:'  Sent it.  '});
  assert.deepEqual(answer,{state:'done',changed:[free],left:[{id:child,why:'waits'}],unnamed:[],unlogged:[]});
  assert.deepEqual([status(fake,child),status(fake,free)],['blocked','done']);
  // The summary the Engine keeps as the result is the typed one; the line before it names the person.
  const sent=kanban.bulks.at(-1);
  assert.deepEqual({status:sent.status,summary:sent.summary,result:sent.result},{status:'done',summary:'Moved to Done by Omar Hale\n\nSent it.',result:'Sent it.'});
  assert.equal(kanban.tasks.find(task=>task.id===free).result,'Sent it.');
  // Completing writes its line under the person's name too, as every other act does.
  assert.deepEqual(comments(fake,free),['Omar Hale: Moved to Done by Omar Hale']);
 } finally { await fake.close(); }
});

test('a priority and an Agent are each one bulk call, "Stop running work first" stops a Task at work before it changes hands, and a Task at work is refused without it', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b]=['One','Two'].map(title=>kanban.task({title,status:'ready',assignee:companyProfile}).id);
  assert.deepEqual(await act([a,b],{priority:7}),{state:'done',changed:[a,b],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual([a,b].map(id=>kanban.tasks.find(task=>task.id===id).priority),[7,7]);
  assert.deepEqual(comments(fake,a),['Omar Hale: Priority changed to 7 by Omar Hale']);
  for(const bad of [1.5,'7',null,2_000_000,Number.NaN]) assert.deepEqual(await act([a],{priority:bad}),{state:'invalid'});
  assert.deepEqual(await act([a,b],{priority:-2}),{state:'done',changed:[a,b],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual(kanban.tasks.find(task=>task.id===a).priority,-2);
  // An Agent for both: one call, a line each, and a tick asked for so they start.
  assert.deepEqual(await act([a,b],{assignee:`agent:${ads}`}),{state:'done',changed:[a,b],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual([a,b].map(id=>kanban.tasks.find(task=>task.id===id).assignee),[profileOf(ads),profileOf(ads)]);
  assert.deepEqual(comments(fake,b).at(-1),'Omar Hale: Given to Ads by Omar Hale');
  assert.equal(kanban.ticks,1);
  kanban.dispatch();
  // Both are at work now: without "Stop running work first" the Engine refuses to hand them over and they stay with Ads.
  const refused=await act([a,b],{assignee:`agent:${lead}`});
  assert.deepEqual(refused,{state:'done',changed:[],left:[{id:a,why:'busy'},{id:b,why:'busy'}],unnamed:[],unlogged:[]});
  assert.deepEqual([a,b].map(id=>kanban.tasks.find(task=>task.id===id).assignee),[profileOf(ads),profileOf(ads)]);
  const taken=await act([a,b],{assignee:`agent:${lead}`,reclaimFirst:true});
  assert.deepEqual(taken,{state:'done',changed:[a,b],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual([a,b].map(id=>kanban.tasks.find(task=>task.id===id).assignee),[companyProfile,companyProfile]);
  // Nobody: the Engine unassigns, and an Agent the reader does not see, or a value that is no Agent, is refused first.
  const idle=kanban.task({title:'Idle',status:'todo',assignee:companyProfile}).id;
  assert.deepEqual(await act([idle],{assignee:null}),{state:'done',changed:[idle],left:[],unnamed:[],unlogged:[]});
  assert.equal(kanban.tasks.find(task=>task.id===idle).assignee,null);
  assert.deepEqual(comments(fake,idle),['Omar Hale: Unassigned by Omar Hale']);
  assert.deepEqual(await act([a],{assignee:`agent:${seo}`}),{state:'invalid'});
  assert.deepEqual(await act([a],{assignee:'Ads'}),{state:'invalid'});
  assert.equal(asked(fake).every(line=>line==='POST /api/plugins/kanban/tasks/bulk'),true);
 } finally { await fake.close(); }
});

test('an archive of several Tasks is one bulk call and names each Task under the person; what would stop asks first', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const quiet=kanban.task({title:'Idea',status:'triage',assignee:profileOf(ads)}).id;
  const working=kanban.task({title:'Meta campaign',status:'running',assignee:profileOf(ads)}).id;
  kanban.run(working,{profile:profileOf(ads)});
  assert.deepEqual(await act([quiet,working],{archive:true}),{state:'stops',stops:[{about:working,kind:'run',title:'Meta campaign',agent:'Ads',agent_id:ads}]});
  assert.deepEqual(kanban.bulks,[]);
  const db=reader();
  assert.deepEqual(await archiveCompanyCards(db,{company,me,cards:[quiet,working],stop:true},{store:db}),{state:'archived',archived:[quiet,working],left:[],unlogged:[]});
  assert.deepEqual(kanban.bulks.map(body=>({ids:body.ids,archive:body.archive})),[{ids:[quiet,working],archive:true}]);
  assert.deepEqual([status(fake,quiet),status(fake,working)],['archived','archived']);
  assert.deepEqual(comments(fake,quiet),['Omar Hale: Archived by Omar Hale']);
 } finally { await fake.close(); }
});

test('a Task of an Agent hidden from the reader, one that is gone, and a request of no shape change nothing', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const mine=kanban.task({title:'Mine',status:'todo',assignee:profileOf(ads)}).id;
  const theirs=kanban.task({title:'SEO plan',status:'todo',assignee:profileOf(seo)}).id;
  const answer=await act([mine,theirs,'t_gone'],{priority:5});
  assert.deepEqual(answer,{state:'done',changed:[mine],left:[{id:theirs,why:'missing'},{id:'t_gone',why:'missing'}],unnamed:[],unlogged:[]});
  assert.deepEqual([mine,theirs].map(id=>kanban.tasks.find(task=>task.id===id).priority),[5,0]);
  assert.deepEqual(kanban.bulks.map(body=>body.ids),[[mine]]);
  assert.deepEqual(comments(fake,theirs),[]);
  const before=kanban.bulks.length;
  for(const cards of [[],'t_1',[1],['bad id'],Array.from({length:201},(_,n)=>`t_${n}`)]) assert.deepEqual(await act(cards,{priority:1}),{state:'invalid'});
  for(const what of [null,{},{status:3},{archive:false},{priority:1,status:'ready',foo:1}.foo]) assert.deepEqual(await act([mine],what),{state:'invalid'});
  // A Task of no one's reach: nothing is asked of the Engine.
  assert.deepEqual(await act([theirs],{priority:4}),{state:'done',changed:[],left:[{id:theirs,why:'missing'}],unnamed:[],unlogged:[]});
  assert.equal(kanban.bulks.length,before);
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.method)==='DELETE'&&String(request.path).startsWith('/api/plugins/kanban/tasks')));
 } finally { await fake.close(); }
});

test('the bulk act changes the Tasks of the board it names, and the comment lands there too', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.makeBoard({slug:'launch',name:'Launch'});
  const launch=kanban.on('launch');
  const mine=launch.task({title:'On Launch',status:'todo'}).id;
  const other=kanban.task({title:'On Default',status:'todo'}).id;
  const owner=reader();
  const withRows=(task)=>({...owner,from:table=>table==='kanban_cards'?{select:()=>{ const rows=Promise.resolve({data:[{task_id:task,made_by:me}],error:null}); const read={eq:()=>read,then:(done,failed)=>rows.then(done,failed)}; return read; }}:owner.from(table)});
  assert.deepEqual(await bulkCompanyCards(withRows(mine),{company,person:me,cards:[mine],act:{priority:3},board:'launch'}),{state:'done',changed:[mine],left:[],unnamed:[],unlogged:[]});
  assert.equal(launch.tasks.find(task=>task.id===mine).priority,3);
  assert.deepEqual(launch.comments.filter(row=>row.task_id===mine).map(row=>row.body),['Priority changed to 3 by Omar Hale']);
  assert.ok(fake.settings.managementRequests.some(request=>String(request.path).includes('tasks/bulk?board=launch')));
  // A Task of the default board is not on this one.
  assert.deepEqual(await bulkCompanyCards(withRows(other),{company,person:me,cards:[other],act:{priority:3},board:'launch'}),{state:'done',changed:[],left:[{id:other,why:'missing'}],unnamed:[],unlogged:[]});
 } finally { await fake.close(); }
});

test('a line under the person\'s name the Engine does not take is reported as unnamed, and the change stays', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b]=['One','Two'].map(title=>kanban.task({title,status:'todo'}).id);
  kanban.refuseComments=true;
  assert.deepEqual(await act([a,b],{priority:9}),{state:'done',changed:[a,b],left:[],unnamed:[a,b],unlogged:[]});
  assert.deepEqual(kanban.tasks.filter(task=>[a,b].includes(task.id)).map(task=>task.priority),[9,9]);
  kanban.refuseComments=false;
 } finally { await fake.close(); }
});

test('a bulk write holds each Task\'s own queue, so it never lands between the steps of a restore of one of them', async () => {
 const connection={address:'queue-test'};
 const order=[];
 let release=()=>{};
 const restore=whileCards(connection,['t_b'],'default',()=>new Promise(done=>{ order.push('restore holds'); release=()=>{ order.push('restore ends'); done(null); }; }));
 const bulk=whileCards(connection,['t_b','t_a'],'default',async()=>{ order.push('bulk runs'); });
 // Another bulk write naming the same Tasks the other way round does not wait on this one.
 const other=whileCards(connection,['t_a','t_b'],'default',async()=>{ order.push('other runs'); });
 await new Promise(done=>setTimeout(done,20));
 assert.deepEqual(order,['restore holds']);
 release();
 await Promise.all([restore,bulk,other]);
 assert.deepEqual(order,['restore holds','restore ends','bulk runs','other runs']);
});

test('an archive waits for the queue a restore of the same Task holds, and goes out as one bulk call once it is let go', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Being restored',status:'todo'}).id;
  let release=()=>{};
  // The queue is keyed by the Engine's address, as the handle's own restore holds it.
  const connection=await (await import('../lib/company-engine.mjs')).engineOf(company);
  const holding=whileCards(connection,[id],'default',()=>new Promise(done=>{ release=()=>done(null); }));
  const archiving=act([id],{archive:true});
  await new Promise(done=>setTimeout(done,50));
  assert.deepEqual(asked(fake),[]);
  release(); await holding;
  assert.deepEqual(await archiving,{state:'done',changed:[id],left:[],unnamed:[],unlogged:[]});
  assert.deepEqual(asked(fake),['POST /api/plugins/kanban/tasks/bulk']);
 } finally { await fake.close(); }
});

test('a bulk move leaves a Task that has moved since the person saw it, names it, and moves the rest', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const finished=kanban.task({title:'December ads',status:'done',assignee:profileOf(ads)}).id;
  const waiting=kanban.task({title:'Email',status:'ready'}).id;
  const was={[finished]:'ready',[waiting]:'ready'};
  // The Agent finished one after the page drew both in Ready: it is not reopened.
  assert.deepEqual(await act([finished,waiting],{status:'todo',was}),{state:'done',changed:[waiting],left:[{id:finished,why:'moved'}],unnamed:[],unlogged:[]});
  assert.deepEqual([status(fake,finished),status(fake,waiting)],['done','todo']);
  // Completed with a note: the one already done does not get it, and is named; with no note there is nothing to say of it.
  assert.deepEqual((await act([finished],{status:'done',was,summary:'Sent it.'})).left,[{id:finished,why:'moved'}]);
  assert.deepEqual((await act([finished],{status:'done',was})).left,[]);
 } finally { await fake.close(); }
});

test('a bulk Undo takes back a Task the dispatcher has started since, and leaves one already started again at work', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',status:'running',assignee:profileOf(ads)}).id;
  const was={[id]:['ready','running']};
  assert.deepEqual(await act([id],{status:'ready',was}),{state:'done',changed:[],left:[],unnamed:[],unlogged:[]});
  assert.equal(status(fake,id),'running');
  assert.deepEqual((await act([id],{status:'todo',was})).changed,[id]);
  assert.equal(status(fake,id),'todo');
 } finally { await fake.close(); }
});
