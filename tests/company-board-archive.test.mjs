import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { archiveCompanyCards, readArchivedCards, readArchivedNames, restoreCompanyCards } from '../lib/company-board-archive.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill } from '../lib/business-lines-skill.mjs';
import { until } from './until.mjs';

// Spec #831 (#842): a person clears the board without losing anything. Archiving is the Engine's archived status, read
// and written through the Engine handle on the wire fake, as the reader may see the board: a Card leaves the board and
// its column's count, an Agent's open Run is stopped only once the person confirmed, a Card that waited for it goes on,
// and Restore (Undo, or the archived list's) puts it back where it was without starting anything. The Engine's delete is
// never asked (tests/engine-routes.mjs holds that for the whole browser suite).
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
// The reader, `me`, an Administrator unless named otherwise: a Card with no Agent and no row beside it is shown only to an
// Administrator (lib/company-board.mjs shownWithoutAgent).
const me='3a000000-0000-0000-0000-000000000001';
// The reader's own session, Seo among the Company's profiles but hidden from this reader. `rows` are the task ids that
// have gtmworks's row beside them.
const reader=(seen=agents,{role='owner',rows=[],logged=null,failLog=false}={})=>({rpc:async (name,args)=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:seen,error:null};
 if(name==='log_board_task') { if(failLog) return {data:null,error:{message:'down'}}; logged?.push(args); return {data:null,error:null}; }
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 // The rows beside the Tasks, which say who made them (#2155), and the active Members whom a Task may wait on (#841):
 // the reader alone.
 const answer=table==='kanban_cards'?rows.map(row=>({task_id:typeof row==='string'?row:row.id,made_by:me}))
  :table==='members'?[{person_id:me,role,people:{name:'Reader'}}]:null;
 const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer?{data:answer,error:null}:{data:null,error:{message:`unexpected ${table}`}}).then(done,failed)};
 return read;
}});
// The Activity row of a Task archived or restored is the server's own write (#3357): the test's database stands in for
// both the reader's session and the server's client, as tests/company-board-cards.test.mjs does for a made Task.
const archive=(db,request)=>archiveCompanyCards(db,request,{store:db});
const restore=(db,request)=>restoreCompanyCards(db,request,{store:db});
const columnOf=async(id,db=reader())=>(await readCompanyBoard(db,{company,me})).cards.find(card=>card.id===id)?.column??null;
const kanbanAsked=fake=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban')).map(request=>`${request.method} ${String(request.path).split('?')[0]}`);

test('an archived Card leaves the board and its column, and Restore puts it back in the same column', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const idea=kanban.task({title:'Reel: a day in an accountant\'s life',status:'triage'}).id;
  const planned=kanban.task({title:'December ad copy',status:'ready',assignee:profileOf(ads)}).id;
  const done=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads)}).id;
  kanban.run(done,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Sent the weekly report.',ended_at:1});
  const archived=await archive(reader(),{company,me,cards:[idea,planned,done]});
  assert.deepEqual(archived,{state:'archived',archived:[idea,planned,done],left:[],unlogged:[]});
  const board=await readCompanyBoard(reader(),{company,me});
  assert.deepEqual(board.cards.map(card=>card.id),[]);
  const restored=await restore(reader(),{company,me,cards:[idea,planned,done]});
  assert.deepEqual(restored,{state:'restored',restored:[idea,planned,done],left:[],unlogged:[]});
  assert.deepEqual([await columnOf(idea),await columnOf(planned),await columnOf(done)],['triage','ready','done']);
  // A done Card keeps its summary, and Restore asked the dispatcher for no tick: nothing started.
  assert.equal(kanban.tasks.find(task=>task.id===done).status,'done');
  assert.equal(fake.settings.kanban.detail(done).task.latest_summary,'Sent the weekly report.');
  assert.equal(kanban.ticks,0);
  assert.equal(kanban.tasks.find(task=>task.id===planned).status,'ready');
  assert.ok(!kanbanAsked(fake).some(route=>route.startsWith('DELETE')));
 } finally { await fake.close(); }
});

// #3339: the Engine's own `archived` event names no actor, so each Task archived or restored through gtmworks writes one
// row of the Activity log under the person's name (log_board_task), with its id, its title as it was and its Agent. The
// rows are written once the Engine has done the act, one for each Task, by the server's own client (#3357), and a refused
// archive writes none.
test('archiving writes one Activity row a Task under the person, and restoring one a Task (#3339)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const idea=kanban.task({title:'A podcast',status:'triage'}).id;
  const done=kanban.task({title:'Weekly report',status:'done',assignee:profileOf(ads)}).id;
  const logged=[];
  assert.deepEqual(await archive(reader(agents,{logged}),{company,me,cards:[idea,done]}),{state:'archived',archived:[idea,done],left:[],unlogged:[]});
  // A few rows are written at a time, so their order is the RPC's to choose: one row each, by Task.
  assert.deepEqual(logged.map(row=>({person:row.person,act:row.act,agent:row.agent,board:row.board,task:row.task,title:row.title})).sort((a,b)=>a.task<b.task?-1:1),[
   {person:me,act:'task_archived',agent:null,board:'default',task:idea,title:'A podcast'},
   {person:me,act:'task_archived',agent:ads,board:'default',task:done,title:'Weekly report'},
  ].sort((a,b)=>a.task<b.task?-1:1));
  for(const row of logged) assert.match(row.change,/^[0-9a-f-]{36}$/);
  // A refused archive (a Card an Agent works on, not confirmed) writes nothing.
  const running=kanban.task({title:'Meta campaign',status:'running',assignee:profileOf(ads)}).id;
  kanban.run(running,{profile:profileOf(ads)});
  assert.equal((await archive(reader(agents,{logged}),{company,me,cards:[running]})).state,'stops');
  assert.equal(logged.length,2);
  // Restoring writes one row a Task, with the title as it was.
  logged.length=0;
  assert.deepEqual(await restore(reader(agents,{logged}),{company,me,cards:[done]}),{state:'restored',restored:[done],left:[],unlogged:[]});
  assert.deepEqual(logged.map(row=>({act:row.act,agent:row.agent,task:row.task,title:row.title})),[
   {act:'task_restored',agent:ads,task:done,title:'Weekly report'},
  ]);
  // A Task of another board is logged with that board, archived and restored (#5283).
  kanban.makeBoard({slug:'launch',name:'Launch'});
  const there=kanban.on('launch').task({title:'Launch post',status:'todo',assignee:profileOf(ads)}).id;
  logged.length=0;
  await archive(reader(agents,{logged}),{company,me,cards:[there],board:'launch'});
  await restore(reader(agents,{logged}),{company,me,cards:[there],board:'launch'});
  assert.deepEqual(logged.map(row=>[row.act,row.task,row.board]),[['task_archived',there,'launch'],['task_restored',there,'launch']]);
  // A Task with no Agent on the board whose own record names an Agent hidden from some Members carries no title: a row
  // naming no Agent is read by every Member, and its record keeps the assignee and Run that unassigning does not remove.
  const unassigned=kanban.task({title:'Competitor pricing leak',status:'todo',assignee:profileOf(seo)}).id;
  kanban.run(unassigned,{profile:profileOf(seo)});
  kanban.tasks.find(task=>task.id===unassigned).assignee=null;
  logged.length=0;
  await archive(reader(agents,{logged}),{company,me,cards:[unassigned]});
  assert.deepEqual(logged.map(row=>[row.agent,row.title]),[[null,'']]);
  // A row the log cannot keep leaves the act as it was and names the Task, for the person to be told.
  const quiet=kanban.task({title:'Email to old subscribers',status:'todo'}).id;
  assert.deepEqual(await archive(reader(agents,{failLog:true}),{company,me,cards:[quiet]}),{state:'archived',archived:[quiet],left:[],unlogged:[quiet]});
  assert.deepEqual(await restore(reader(agents,{failLog:true}),{company,me,cards:[quiet]}),{state:'restored',restored:[quiet],left:[],unlogged:[quiet]});
  // The row is the server's own write (#3357): a session's call to the log is refused, and the archive still writes it
  // through the server's client, under the person the archive was asked by.
  const writes=[]; const server=reader(agents,{logged:writes});
  const session={...server,rpc:async (name,args)=>name==='log_board_task'?{data:null,error:{message:'permission denied for function log_board_task'}}:server.rpc(name,args)};
  assert.deepEqual(await archiveCompanyCards(session,{company,me,cards:[quiet]},{store:server}),{state:'archived',archived:[quiet],left:[],unlogged:[]});
  assert.deepEqual(writes.map(row=>[row.person,row.act]),[[me,'task_archived']]);
 } finally { await fake.close(); }
});

test('a Card an Agent works on asks once: nothing is archived until the person confirms, then its Run is stopped, and Undo gives the work back', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const running=kanban.task({title:'Meta campaign',status:'running',assignee:profileOf(ads)}).id;
  const run=kanban.run(running,{profile:profileOf(ads)});
  const question=kanban.task({title:'Google Ads numbers',status:'blocked',assignee:companyProfile}).id;
  const quiet=kanban.task({title:'Email to old subscribers',status:'todo'}).id;
  const asked=await archive(reader(),{company,me,cards:[running,question,quiet]});
  assert.deepEqual(asked,{state:'stops',stops:[{about:running,kind:'run',title:'Meta campaign',agent:'Ads',agent_id:ads},
   {about:question,kind:'question',title:'Google Ads numbers',agent:'Lead',agent_id:lead}]});
  assert.deepEqual([await columnOf(running),await columnOf(question),await columnOf(quiet)],['running','blocked','todo']);
  const archived=await archive(reader(),{company,me,cards:[running,question,quiet],stop:true});
  assert.deepEqual(archived,{state:'archived',archived:[running,question,quiet],left:[],unlogged:[]});
  assert.deepEqual({status:run.status,outcome:run.outcome,ended:run.ended_at!=null},{status:'reclaimed',outcome:'reclaimed',ended:true});
  // Undo: the Card that was worked on is ready again and the dispatcher is asked at once, so its Agent goes on. The
  // question's Card cannot be put back to wait on its question (the Engine re-blocks it into triage): it comes back
  // stopped with its Agent, and neither that tick nor the Engine's next one starts it.
  const undone=await restore(reader(),{company,me,cards:[running,question,quiet],undo:true});
  assert.deepEqual(undone,{state:'restored',restored:[running,question,quiet],left:[],unlogged:[]});
  assert.equal(kanban.ticks,1);
  assert.deepEqual([await columnOf(running),await columnOf(question),await columnOf(quiet)],['running','scheduled','ready']);
  kanban.dispatch();
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===question)),{status:'scheduled',assignee:companyProfile});
 } finally { await fake.close(); }
});

test('Restore starts nothing: a Card that was worked on, waited on a question, was in review or was stopped comes back stopped with its Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const cards=['running','blocked','review','scheduled'].map(status=>kanban.task({title:`Card ${status}`,status,assignee:profileOf(ads)}).id);
  kanban.run(cards[0],{profile:profileOf(ads)});
  await archive(reader(),{company,me,cards,stop:true});
  // Every move out of the archive goes through a Card with no Agent, which the dispatcher never starts, and the Agent
  // comes back only once the Card is stopped.
  const restored=await restore(reader(),{company,me,cards});
  const moves=kanban.patches.filter(patch=>cards.includes(patch.id)&&patch.body.status!=='archived');
  assert.deepEqual(moves.filter(patch=>patch.id===cards[1]).map(patch=>patch.body),[{assignee:'',status:'ready'},{status:'scheduled'},{assignee:profileOf(ads)}]);
  assert.ok(moves.every(patch=>patch.body.status!=='ready'||patch.body.assignee===''));
  assert.deepEqual(restored,{state:'restored',restored:cards,left:[],unlogged:[]});
  assert.equal(kanban.ticks,0);
  kanban.dispatch();
  for(const id of cards) assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===id)),{status:'scheduled',assignee:profileOf(ads)});
  const board=await readCompanyBoard(reader(),{company,me});
  for(const id of cards) assert.deepEqual((({column,symbol,agent})=>({column,symbol,agent}))(board.cards.find(card=>card.id===id)),{column:'scheduled',symbol:{kind:'stopped'},agent:{id:ads,name:'Ads'}});
 } finally { await fake.close(); }
});

test('a Card that waited on a person (a question or a review) comes back Planned with the same Agent, by Undo or Restore, and starts only after Continue (Omar, 2026-11-27)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const question=kanban.task({title:'Which city for the shoot?',status:'blocked',assignee:profileOf(ads)}).id;
  const review=kanban.task({title:'SEO article',status:'review',assignee:profileOf(ads)}).id;
  assert.deepEqual([await columnOf(question),await columnOf(review)],['blocked','review']);
  await archive(reader(),{company,me,cards:[question,review],stop:true});
  assert.deepEqual(await restore(reader(),{company,me,cards:[question],undo:true}),{state:'restored',restored:[question],left:[],unlogged:[]});
  assert.deepEqual(await restore(reader(),{company,me,cards:[review]}),{state:'restored',restored:[review],left:[],unlogged:[]});
  const seen=async id=>(({column,symbol,agent})=>({column,symbol,agent}))((await readCompanyBoard(reader(),{company,me})).cards.find(card=>card.id===id));
  for(const id of [question,review]) assert.deepEqual(await seen(id),{column:'scheduled',symbol:{kind:'stopped'},agent:{id:ads,name:'Ads'}});
  // The dispatcher's tick starts neither: no Run opens on them.
  const runs=id=>kanban.runs.filter(run=>run.task_id===id&&run.ended_at==null).length;
  kanban.dispatch();
  assert.deepEqual([runs(question),runs(review)],[0,0]);
  // Continue (the Engine's move from stopped to ready) lets the question's Card go on, and the next tick starts it.
  assert.equal(kanban.status(question,'ready'),null);
  kanban.dispatch();
  assert.deepEqual([runs(question),runs(review)],[1,0]);
 } finally { await fake.close(); }
});

// #1971: a Card the Engine handed to a person after its Agent blocked for the same cause twice waits on a person as a
// question (`triage`, `block_loop_detected`, #1883). It is no idea: archived and restored, by Restore or by Undo, it comes
// back stopped with its Agent as a blocked Card does, and its Agent starts nothing. Archived and restored again, it stops
// again.
test('a Card archived while waiting on a person after a block loop comes back stopped with its Agent, not as work', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Thursday hooks',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.block(id,{reason:'Here is the first draft. OK?',kind:'needs_input'});
  assert.equal(kanban.status(id,'ready'),null);
  kanban.dispatch();
  kanban.block(id,{reason:'Here is the draft with your two hooks. OK?',kind:'needs_input'});
  const seen=async()=>(({column,symbol,agent})=>({column,symbol,agent}))((await readCompanyBoard(reader(),{company,me})).cards.find(card=>card.id===id));
  assert.deepEqual(await seen(),{column:'triage',symbol:{kind:'question'},agent:{id:ads,name:'Ads'}});
  assert.deepEqual(await archive(reader(),{company,me,cards:[id],stop:true}),{state:'archived',archived:[id],left:[],unlogged:[]});
  // Undo: a question's Card comes back stopped with its Agent, and the Undo asks for no tick, since nothing was being worked.
  const ticks=kanban.ticks;
  assert.deepEqual(await restore(reader(),{company,me,cards:[id],undo:true}),{state:'restored',restored:[id],left:[],unlogged:[]});
  assert.equal(kanban.ticks,ticks,'the Undo starts nothing');
  assert.deepEqual(await seen(),{column:'scheduled',symbol:{kind:'stopped'},agent:{id:ads,name:'Ads'}});
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===id)),{status:'scheduled',assignee:profileOf(ads)});
  kanban.dispatch();
  assert.equal(kanban.runs.filter(run=>run.task_id===id&&run.ended_at==null).length,0,'the dispatcher starts no Run on it');
  // The second archive and restore: stopped again.
  assert.deepEqual(await archive(reader(),{company,me,cards:[id]}),{state:'archived',archived:[id],left:[],unlogged:[]});
  assert.deepEqual(await restore(reader(),{company,me,cards:[id]}),{state:'restored',restored:[id],left:[],unlogged:[]});
  assert.deepEqual(await seen(),{column:'scheduled',symbol:{kind:'stopped'},agent:{id:ads,name:'Ads'}});
 } finally { await fake.close(); }
});

// #1971: a Card in triage that is an idea (made there, or moved there by a person after a block loop) restores to triage,
// where the Card the Engine handed over still waits on a person and comes back stopped.
test('a Card in triage that is an idea, or one a person moved there after a block loop, restores to triage', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const idea=kanban.task({title:'A podcast',status:'triage'}).id;
  const moved=kanban.task({title:'Friday hooks',status:'ready',assignee:profileOf(ads)}).id;
  kanban.dispatch();
  kanban.block(moved,{reason:'OK?',kind:'needs_input'});
  assert.equal(kanban.status(moved,'ready'),null);
  kanban.dispatch();
  kanban.block(moved,{reason:'OK now?',kind:'needs_input'});
  assert.equal(kanban.status(moved,'triage'),null);
  const seen=async id=>(({column,symbol,agent})=>({column,symbol,agent}))((await readCompanyBoard(reader(),{company,me})).cards.find(card=>card.id===id));
  assert.deepEqual(await seen(idea),{column:'triage',symbol:null,agent:null});
  assert.deepEqual(await seen(moved),{column:'triage',symbol:null,agent:{id:ads,name:'Ads'}});
  assert.deepEqual(await archive(reader(),{company,me,cards:[idea,moved]}),{state:'archived',archived:[idea,moved],left:[],unlogged:[]});
  assert.deepEqual(await restore(reader(),{company,me,cards:[idea,moved]}),{state:'restored',restored:[idea,moved],left:[],unlogged:[]});
  assert.deepEqual(await seen(idea),{column:'triage',symbol:null,agent:null});
  assert.deepEqual(await seen(moved),{column:'triage',symbol:null,agent:{id:ads,name:'Ads'}});
  assert.deepEqual([kanban.tasks.find(task=>task.id===idea).status,kanban.tasks.find(task=>task.id===moved).status],['triage','triage']);
 } finally { await fake.close(); }
});

test('a restore the Engine refuses part way starts nothing, a stopped Card that waits for an open one waits after Continue, and a done Card with nothing said comes back stopped', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const refused=kanban.task({title:'Meta campaign',status:'blocked',assignee:profileOf(ads)}).id;
  const parent=kanban.task({title:'Brand book',status:'ready',assignee:profileOf(ads)}).id;
  const child=kanban.task({title:'Ad copy',status:'blocked',assignee:profileOf(ads)}).id;
  kanban.link(parent,child);
  const silent=kanban.task({title:'Old report',status:'done',assignee:profileOf(ads)}).id;
  await archive(reader(),{company,me,cards:[refused,child,silent],stop:true});
  // The Engine refuses the stop: the Card stays out of the archive with no Agent, so no tick starts it, and it is named.
  let patched=0;
  fake.settings.managedFail=(method,path)=>method==='PATCH'&&path.startsWith(`/api/plugins/kanban/tasks/${refused}`)&&++patched===2?409:null;
  assert.deepEqual(await restore(reader(),{company,me,cards:[refused]}),{state:'restored',restored:[],left:[refused],unlogged:[]});
  fake.settings.managedFail=null;
  kanban.dispatch();
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===refused)),{status:'ready',assignee:null});
  // Waiting for an open Card, it is stopped too, and Continue lets it wait for that Card rather than start.
  assert.deepEqual(await restore(reader(),{company,me,cards:[child,silent]}),{state:'restored',restored:[child,silent],left:[],unlogged:[]});
  assert.equal(kanban.status(child,'ready'),null);
  assert.equal(kanban.tasks.find(task=>task.id===child).status,'todo');
  // A done Card the Engine holds no summary or result for cannot be done again: it comes back stopped with its Agent.
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===silent)),{status:'scheduled',assignee:profileOf(ads)});
 } finally { await fake.close(); }
});

test('a move out of the archive whose answer is lost keeps the Card with no Agent, and two restores of one Card at once restore it once', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const lost=kanban.task({title:'Meta campaign',status:'blocked',assignee:profileOf(ads)}).id;
  const twice=kanban.task({title:'Google Ads numbers',status:'running',assignee:profileOf(ads)}).id;
  kanban.run(twice,{profile:profileOf(ads)});
  await archive(reader(),{company,me,cards:[lost,twice],stop:true});
  // The Engine made the move to ready, but its answer never came: the Card may be out of the archive, so its Agent is not
  // given back, and no tick starts it.
  kanban.loseAnswer=(id,body)=>id===lost&&body.status==='ready';
  assert.deepEqual(await restore(reader(),{company,me,cards:[lost]}),{state:'restored',restored:[],left:[lost],unlogged:[]});
  kanban.loseAnswer=null;
  kanban.dispatch();
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===lost)),{status:'ready',assignee:null});
  // Two restores at once (a double click, two tabs), the first one's first move slow: the second waits for it, reads the
  // Card once it is done and leaves it.
  let held=false;
  fake.settings.managedDelay=(method,path)=>method==='PATCH'&&path.startsWith(`/api/plugins/kanban/tasks/${twice}`)&&!held?(held=true,300):null;
  const [first,second]=await Promise.all([restore(reader(),{company,me,cards:[twice]}),restore(reader(),{company,me,cards:[twice]})]);
  fake.settings.managedDelay=null;
  assert.deepEqual([first.restored,second.restored].flat(),[twice]);
  kanban.dispatch();
  assert.deepEqual((({status,assignee})=>({status,assignee}))(kanban.tasks.find(task=>task.id===twice)),{status:'scheduled',assignee:profileOf(ads)});
 } finally { await fake.close(); }
});

test('a Card with no Agent fails closed: during a restore a Member who cannot see its Agent gets nothing, whatever its row says, and an idea Card with a row shows as before', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const everyone=[...agents,{agent:'3b000000-0000-0000-0000-000000000021',name:'Seo',profile:profileOf(seo),main:false}];
  const secret=kanban.task({title:'Competitor pricing leak',status:'blocked',assignee:profileOf(seo)}).id;
  const idea=kanban.task({title:'Reel: a day in an accountant\'s life',status:'triage'}).id;
  const loose=kanban.task({title:'Card an Agent made for nobody',status:'todo'}).id;
  // The Contributor sees neither Seo nor Seo's Card; a Card with no Agent shows to them only with its row. Seo's Card has
  // a row too, as one the board made for Seo has (lib/company-board-cards.mjs makeCompanyCard), and it still names the
  // Member the Card was given before Seo, as a row whose update failed after the Agent was given would: a row alone is
  // no leave, whatever it says.
  const contributor=(rows=[idea,{id:secret,member:me}])=>reader(agents,{role:'contributor',rows});
  const shown=async db=>(await readCompanyBoard(db,{company,me})).cards.map(card=>card.id);
  assert.deepEqual(await shown(contributor()),[idea]);
  assert.deepEqual((await shown(reader(everyone,{rows:[idea]}))).sort(),[secret,idea,loose].sort());
  await archive(reader(everyone,{rows:[idea]}),{company,me,cards:[secret],stop:true});
  assert.deepEqual((await readArchivedCards(contributor(),{company,me})).cards,[]);
  // An Administrator who sees Seo restores the Card; its stop is held while it has no Agent, and the Contributor's board
  // and archived list read then hold nothing of it.
  const now=()=>kanban.tasks.find(task=>task.id===secret);
  fake.settings.managedDelay=(method,path)=>method==='PATCH'&&path.startsWith(`/api/plugins/kanban/tasks/${secret}`)&&now().status==='ready'&&now().assignee===null?400:null;
  const restoring=restore(reader(everyone,{rows:[idea]}),{company,me,cards:[secret]});
  await until(()=>now().status==='ready'&&now().assignee===null,'the restore to hold the Card with no Agent');
  const during={board:await shown(contributor()),archived:(await readArchivedCards(contributor(),{company,me})).cards.map(card=>card.id)};
  fake.settings.managedDelay=null;
  assert.deepEqual(await restoring,{state:'restored',restored:[secret],left:[],unlogged:[]});
  assert.deepEqual(during,{board:[idea],archived:[]});
  assert.deepEqual(await shown(contributor()),[idea]);
 } finally { await fake.close(); }
});

test('a Card that waited for an archived Card no longer waits, and waits again once that Card is restored', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const page=kanban.task({title:'Course page copy',status:'ready',assignee:profileOf(ads)}).id;
  const copy=kanban.task({title:'December ad copy',status:'todo',assignee:profileOf(ads)}).id;
  kanban.link(page,copy);
  const symbolOf=async id=>(await readCompanyBoard(reader(),{company,me})).cards.find(card=>card.id===id)?.symbol??null;
  assert.deepEqual(await symbolOf(copy),{kind:'waits',count:1});
  await archive(reader(),{company,me,cards:[page]});
  assert.equal(await symbolOf(copy),null);
  assert.equal(await columnOf(copy),'ready');
  await restore(reader(),{company,me,cards:[page]});
  assert.deepEqual(await symbolOf(copy),{kind:'waits',count:1});
  assert.equal(kanban.ticks,0);
 } finally { await fake.close(); }
});

test('a Card of an Agent hidden from the reader, or one gone from the board meanwhile, is left as it is and named', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const hidden=kanban.task({title:'Seo keywords',status:'ready',assignee:profileOf(seo)}).id;
  const gone=kanban.task({title:'Old webinar',status:'archived'}).id;
  const mine=kanban.task({title:'Weekly report',status:'todo'}).id;
  assert.deepEqual(await archive(reader(),{company,me,cards:[hidden,gone,mine]}),{state:'archived',archived:[mine],left:[hidden,gone],unlogged:[]});
  assert.equal(kanban.tasks.find(task=>task.id===hidden).status,'ready');
  kanban.status(hidden,'archived');
  assert.deepEqual(await restore(reader(),{company,me,cards:[hidden,mine,'t_notthere']}),{state:'restored',restored:[mine],left:[hidden,'t_notthere'],unlogged:[]});
  assert.equal(kanban.tasks.find(task=>task.id===hidden).status,'archived');
  for(const cards of [[],'t_one',[`t_${'x'.repeat(70)}`],Array.from({length:201},(_,n)=>`t_${n}`)]) assert.deepEqual(await archive(reader(),{company,me,cards}),{state:'invalid'});
 } finally { await fake.close(); }
});

test('the archived list is fifty at a time, newest made first, searched by title as a search reads text, and none of a hidden Agent', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.task({title:'مُــهمّة إعلانات ديسمبر',status:'archived',assignee:profileOf(ads)});
  for(let n=2;n<=60;n++) kanban.task({title:`Archived plan ${String(n).padStart(2,'0')}`,status:'archived'});
  kanban.task({title:'Archived plan of Seo',status:'archived',assignee:profileOf(seo)});
  kanban.task({title:'On the board',status:'todo'});
  const first=await readArchivedCards(reader(),{company,me});
  assert.equal(first.state,'found');
  assert.equal(first.total,60);
  assert.equal(first.cards.length,50);
  assert.equal(first.cards[0].title,'Archived plan 60');
  assert.equal(first.cards.at(-1).title,'Archived plan 11');
  assert.equal(first.next,100);
  const rest=await readArchivedCards(reader(),{company,me,count:first.next});
  assert.equal(rest.cards.length,60,'the list is read from its start again, so nothing that moved meanwhile is skipped or read twice');
  assert.equal(rest.cards.at(-1).title,'مُــهمّة إعلانات ديسمبر');
  assert.deepEqual(rest.cards.at(-1).agent,{id:ads,name:'Ads'});
  assert.equal(rest.next,null);
  assert.deepEqual((await readArchivedCards(reader(),{company,me,query:'مهمه'})).cards.map(card=>card.title),['مُــهمّة إعلانات ديسمبر']);
  assert.equal((await readArchivedCards(reader(),{company,me,query:'PLAN 0'})).cards.length,8);
  assert.deepEqual((await readArchivedCards(reader(),{company,me,query:'nothing like it'})).cards,[]);
  assert.ok(!JSON.stringify(first).includes(profileOf(ads)));
  assert.deepEqual(await readArchivedCards(reader(),{company,me,count:0}),{state:'invalid'});
 } finally { await fake.close(); }
});

test('the archived list\'s search reads the seven fields the live board\'s search and the Engine\'s own page read (#2984)', async () => {
 const fake=await engineServing(company);
 try {
  assert.equal((await makeSharedSpace(await companyEngine(company),company)).state,'provided');
  fake.settings.skills.get(`cs-${company.replaceAll('-','')}`).set('business-lines',businessLinesSkill([{slug:'rs-learning',name:'RS Learning',description:'The platform.'}]));
  const kanban=fake.settings.kanban;
  const done=kanban.task({title:'Landing headlines',body:'Three headlines for the Excel course.',status:'done',assignee:profileOf(ads),tenant:'rs-learning'});
  done.result='Recorded the winning headline: «وفّر ساعتين».';
  kanban.run(done.id,{profile:profileOf(ads),status:'done',outcome:'completed',summary:'Picked the shortest one after a lookback.',ended_at:1});
  done.status='archived';
  const other=kanban.task({title:'Weekly report',status:'archived'});
  const found=async query=>(await readArchivedCards(reader(),{company,me,query})).cards.map(card=>card.title);
  // Its id, title, body, result, latest summary, Agent and Business line (its name and its slug); Arabic as a search reads it.
  for(const query of [done.id,'headlines','EXCEL COURSE','winning headline','وفر ساعتين','lookback','ads','RS Learning','rs-learning']) assert.deepEqual(await found(query),['Landing headlines'],query);
  assert.deepEqual(await found(other.id),['Weekly report']);
  assert.deepEqual(await found('nothing like it'),[]);
 } finally { await fake.close(); }
});

// #5276: the search box finds an archived Task by its title whichever board it was on, so its read is of every board at
// once, by the archived list's own rule for who sees which, and carries the name and the board alone.
test('the archived Tasks of every board are read by name, each with its board, and none the reader may not see (#5276)', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  for(const [slug,name] of [['launch','Launch'],['old','Old work']]) kanban.makeBoard({slug,name});
  const reel=kanban.task({title:'Shoot three reels',status:'archived',assignee:profileOf(ads),created_at:10}).id;
  const page=kanban.on('launch').task({title:'Landing page',body:'Three headlines.',status:'archived',assignee:profileOf(ads),created_at:20}).id;
  const loose=kanban.on('launch').task({title:'A Task of nobody',status:'archived',created_at:5}).id;
  kanban.on('launch').task({title:'Seo\'s own',status:'archived',assignee:profileOf(seo)});
  kanban.on('launch').task({title:'Still on the board',status:'done',assignee:profileOf(ads)});
  kanban.on('old').task({title:'On a deleted board',status:'archived',assignee:profileOf(ads)});
  kanban.removeBoard('old');
  const [first,launch]=[{slug:'default',name:'Default'},{slug:'launch',name:'Launch'}];
  const read=await readArchivedNames(reader(),{company,me});
  assert.deepEqual(read,{state:'found',cards:[{id:page,title:'Landing page',board:launch},{id:reel,title:'Shoot three reels',board:first},{id:loose,title:'A Task of nobody',board:launch}]});
  // A Contributor sees a Task with no Agent only by the board's rule: this one has no row beside it.
  assert.deepEqual((await readArchivedNames(reader(agents,{role:'contributor'}),{company,me})).cards.map(card=>card.id),[page,reel]);
  // One board that does not answer leaves no list one board short.
  fake.settings.managedFail=(_method,path)=>path.startsWith('/api/plugins/kanban/board?')&&path.includes('board=launch')?500:null;
  assert.notEqual((await readArchivedNames(reader(),{company,me})).state,'found');
 } finally { await fake.close(); }
});
