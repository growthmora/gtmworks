import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { deleteCompanyCards } from '../lib/company-board-delete.mjs';
import { deleteTask } from '../lib/engine/handle/task-delete.mjs';

// Spec #2118 (#2161): an Administrator or a Manager deletes Tasks for good, as the Engine's own Trash zone does: one
// `DELETE /tasks/{id}` for each Task, through the Engine handle on the wire fake shaped as the pinned Engine answers it
// (`{deleted:true,task_id}`, 404 `task <id> not found`; Hermes v0.23.0 plugin_api.py delete_task). The Task, its comments, files,
// links and Runs go with it. gtmworks adds the one Activity log row under the person's name with the Task's title as it was,
// which also forgets its own row beside the Task (the database function log_task_deleted, which refuses any Role below a Manager
// again). The Role rule itself is the route's (route-permissions.test.mjs), which refuses before anything here is reached.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const me='3a000000-0000-0000-0000-000000000001';
/** The signed-in person's session: the Company's Engine, its Agents and its people as reads, and the Activity log function as a record. */
const reader=(logs=[],{failLog=false}={})=>({rpc:async(name,args)=>{
 if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
 if(name==='company_app_agents') return {data:agents,error:null};
 if(name==='log_task_deleted') { if(failLog) return {data:null,error:{message:'down'}}; logs.push(args); return {data:null,error:null}; }
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{
 const answer=table==='kanban_cards'?[]:table==='members'?[{person_id:me,role:'manager',people:{name:'Omar Abdo'}}]:null;
 const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer?{data:answer,error:null}:{data:null,error:{message:`unexpected ${table}`}}).then(done,failed)};
 return read;
}});
// The Activity row is the server's own write (#3357): the test's database stands in for both the session and the server.
const deleting=(cards,logs,options)=>{ const db=reader(logs,options); return deleteCompanyCards(db,{company,person:me,cards},{store:db}); };
const asked=fake=>fake.settings.managementRequests.filter(request=>request.method==='DELETE').map(request=>`${request.method} ${request.path}`);
const gone=(fake,id)=>!fake.settings.kanban.tasks.some(task=>task.id===id);

test('Tasks are deleted one call each on the Engine, with their comments, Runs and links, and each has one Activity log row with its title', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b,c]=['December ads','Landing page copy','Ramadan ideas'].map(title=>kanban.task({title,status:'ready',assignee:profileOf(ads)}).id);
  kanban.comment(a,'Omar Abdo','Looks good');
  kanban.run(a,{profile:profileOf(ads)});
  kanban.link(a,b);
  const logs=[];
  const answer=await deleting([a,b],logs);
  assert.deepEqual(answer,{state:'done',deleted:[a,b],left:[],unlogged:[]});
  // The Engine's own delete, a Task at a time, on the board the call names.
  assert.deepEqual(asked(fake),[`DELETE /api/plugins/kanban/tasks/${a}?board=default`,`DELETE /api/plugins/kanban/tasks/${b}?board=default`]);
  assert.deepEqual([gone(fake,a),gone(fake,b),gone(fake,c)],[true,true,false]);
  // Nothing of the Task stays on the Engine, and the Task another one waited for is no longer waited for.
  assert.deepEqual([kanban.comments,kanban.runs,kanban.links].map(rows=>rows.filter(row=>row.task_id===a||row.parent_id===a||row.child_id===a).length),[0,0,0]);
  // gtmworks keeps who deleted it and its title as it was: one row each, with its own change id, through the Role-checked function.
  assert.deepEqual(logs.map(row=>[row.person,row.c,row.board,row.task,row.title]),[[me,company,'default',a,'December ads'],[me,company,'default',b,'Landing page copy']]);
  // The row names the Agent the Task was given to, so a Member who may not see that Agent does not read its title in the log.
  assert.deepEqual(logs.map(row=>row.agent),[ads,ads]);
  assert.equal(new Set(logs.map(row=>row.change)).size,2);
  // The Engine's bulk route is never used for a delete, and nothing else of the third Task was touched.
  assert.ok(!fake.settings.managementRequests.some(request=>String(request.path).includes('tasks/bulk')));
  assert.equal(kanban.tasks.find(task=>task.id===c).status,'ready');
 } finally { await fake.close(); }
});

test('a Task of an Agent hidden from the reader and one that is gone are left, and nothing is asked of the Engine for them', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const mine=kanban.task({title:'Mine',status:'todo',assignee:profileOf(ads)}).id;
  const theirs=kanban.task({title:'SEO plan',status:'todo',assignee:profileOf(seo)}).id;
  const logs=[];
  assert.deepEqual(await deleting([mine,theirs,'t_gone'],logs),{state:'done',deleted:[mine],left:[{id:theirs,why:'missing'},{id:'t_gone',why:'missing'}],unlogged:[]});
  assert.deepEqual(asked(fake),[`DELETE /api/plugins/kanban/tasks/${mine}?board=default`]);
  assert.ok(!gone(fake,theirs));
  assert.deepEqual(logs.map(row=>row.task),[mine]);
  // An archived Task is on no board, so it is not deleted from here either.
  const old=kanban.task({title:'Old',status:'archived',assignee:profileOf(ads)}).id;
  assert.deepEqual(await deleting([old],logs),{state:'done',deleted:[],left:[{id:old,why:'missing'}],unlogged:[]});
  assert.ok(!gone(fake,old));
  // A Task deleted on the Engine between the board's read and the press is the Engine's 404: it is left, and no row is written for it.
  const other=kanban.task({title:'Other',status:'todo',assignee:profileOf(ads)}).id;
  const rows=logs.length;
  fake.settings.managedFail=(method,path)=>{ if(method==='DELETE'&&path.includes(other)) { kanban.delete(other); } return null; };
  assert.deepEqual(await deleting([other],logs),{state:'done',deleted:[],left:[{id:other,why:'missing'}],unlogged:[]});
  fake.settings.managedFail=null;
  assert.equal(logs.length,rows);
 } finally { await fake.close(); }
});

test('a request of no shape deletes nothing', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Mine',status:'todo',assignee:profileOf(ads)}).id;
  for(const cards of [[],'t_1',[1],['bad id'],null,Array.from({length:201},(_,n)=>`t_${n}`)]) assert.deepEqual(await deleting(cards,[]),{state:'invalid'});
  const db=reader();
  assert.deepEqual(await deleteCompanyCards(db,{company:'not-a-company',person:me,cards:[id]},{store:db}),{state:'invalid'});
  assert.deepEqual(await deleteTask(company,'bad id'),{state:'invalid'});
  assert.deepEqual(await deleteTask(company,id,'Not A Slug'),{state:'invalid'});
  assert.deepEqual(asked(fake),[]);
  assert.ok(!gone(fake,id));
 } finally { await fake.close(); }
});

test('the delete is of the board it names, and a Task of the default board is not on another', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  kanban.makeBoard({slug:'launch',name:'Launch'});
  const launch=kanban.on('launch');
  const mine=launch.task({title:'On Launch',status:'todo',assignee:profileOf(ads)}).id;
  const other=kanban.task({title:'On Default',status:'todo',assignee:profileOf(ads)}).id;
  const logs=[];
  const db=reader(logs);
  assert.deepEqual(await deleteCompanyCards(db,{company,person:me,cards:[mine,other],board:'launch'},{store:db}),{state:'done',deleted:[mine],left:[{id:other,why:'missing'}],unlogged:[]});
  assert.deepEqual(asked(fake),[`DELETE /api/plugins/kanban/tasks/${mine}?board=launch`]);
  assert.deepEqual(logs.map(row=>[row.board,row.task]),[['launch',mine]]);
  assert.ok(!launch.tasks.some(task=>task.id===mine)&&kanban.tasks.some(task=>task.id===other));
 } finally { await fake.close(); }
});

test('an Engine that stops answering is asked once, the Tasks after it are left, and the ones already deleted keep their rows', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b,c]=['One','Two','Three'].map(title=>kanban.task({title,status:'todo',assignee:profileOf(ads)}).id);
  const logs=[];
  fake.settings.managedFail=(method,path)=>method==='DELETE'&&path.includes(b)?500:null;
  assert.deepEqual(await deleting([a,b,c],logs),{state:'done',deleted:[a],left:[{id:b,why:'engine'},{id:c,why:'engine'}],unlogged:[]});
  // The refused call is the last one made: `c` is never asked. (`managed` keeps the calls the fake answered with a failure too.)
  assert.deepEqual(fake.settings.managed.filter(request=>request.method==='DELETE').map(request=>request.path),[`/api/plugins/kanban/tasks/${a}?board=default`,`/api/plugins/kanban/tasks/${b}?board=default`]);
  assert.deepEqual([gone(fake,a),gone(fake,b),gone(fake,c)],[true,false,false]);
  assert.deepEqual(logs.map(row=>row.task),[a]);
  // With the first Task refused, nothing was deleted and the answer is the failure.
  assert.deepEqual(await deleting([b,c],logs),{state:'unreachable'});
  fake.settings.managedFail=null;
 } finally { await fake.close(); }
});

test('an Engine answer lost after it took the delete is read back from the board and the Task is logged once; a Task that stays is left', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a,b]=['Lost answer','Still there'].map(title=>kanban.task({title,status:'todo',assignee:profileOf(ads)}).id);
  const logs=[];
  // The Engine deletes `a`, then its reply never arrives (the fake answers 500 after the delete); `b` is refused and stays.
  fake.settings.managedFail=(method,path)=>{ if(method!=='DELETE') return null; if(path.includes(a)) { kanban.delete(a); return 500; } return path.includes(b)?500:null; };
  assert.deepEqual(await deleting([a,b],logs),{state:'done',deleted:[a],left:[{id:b,why:'engine'}],unlogged:[]});
  assert.deepEqual(logs.map(row=>[row.task,row.title]),[[a,'Lost answer']]);
  assert.deepEqual([gone(fake,a),gone(fake,b)],[true,false]);
  fake.settings.managedFail=null;
 } finally { await fake.close(); }
});

test('a Task that the Engine still holds after a lost answer, archived meanwhile, is not logged as deleted', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const [a]=['Archived meanwhile'].map(title=>kanban.task({title,status:'todo',assignee:profileOf(ads)}).id);
  const logs=[];
  // The Task is archived after the first board read, so the board no longer lists it, and the delete's answer is lost: the Engine
  // still holds it, and nothing says it was deleted.
  fake.settings.managedFail=(method,path)=>{ if(method==='DELETE'&&path.includes(a)) { kanban.tasks.find(task=>task.id===a).status='archived'; return 500; } return null; };
  assert.deepEqual(await deleting([a],logs),{state:'unreachable'});
  assert.deepEqual(logs,[]);
  assert.equal(gone(fake,a),false);
  fake.settings.managedFail=null;
 } finally { await fake.close(); }
});

test('an Activity log row the database does not take is reported as unlogged, and the Task stays deleted', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'One',status:'todo',assignee:profileOf(ads)}).id;
  assert.deepEqual(await deleting([id],[],{failLog:true}),{state:'done',deleted:[id],left:[],unlogged:[id]});
  assert.ok(gone(fake,id));
 } finally { await fake.close(); }
});

test('the Engine handle answers a Task it does not hold as missing and the one it deleted as deleted, in the pinned Engine\'s own words', async () => {
 const fake=await engineServing(company);
 try {
  const id=fake.settings.kanban.task({title:'One',status:'todo'}).id;
  assert.deepEqual(await deleteTask(company,id),{state:'deleted'});
  assert.deepEqual(await deleteTask(company,id),{state:'missing'});
 } finally { await fake.close(); }
});
