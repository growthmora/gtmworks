import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { nudgeCompanyDispatcher } from '../lib/company-board-cards.mjs';
import { routePermission } from '../lib/route-permissions.mjs';

// Spec #2118 (#2156): "Nudge dispatcher" asks the Company's Engine's dispatcher for one tick now, for a Member who may
// write (an Administrator, a Manager or a Contributor); a Viewer, and anyone who is no Member, is refused before the Engine
// is asked. The Engine's own answer (what it spawned) goes nowhere: only that it was asked.
const company='10000000-0000-0000-0000-000000000001';
const file='app/api/board/dispatch/route.ts';
const people=roles=>({auth:{getUser:async()=>({data:{user:{id:'p'}}})},from:table=>{
 assert.equal(table,'members');
 const read={select:()=>read,eq:()=>read,is:()=>read,maybeSingle:async()=>({data:roles?{role:roles}:null,error:null})};
 return read;
}});
const reader={rpc:async name=>name==='company_engine_target'?{data:[{profile:`co-${company.replaceAll('-','')}`,profiles:[]}],error:null}:{data:null,error:{message:'unexpected'}}};

test('the route asks for a Member who may write: Administrator, Manager and Contributor pass, a Viewer and a stranger do not', async () => {
 for(const role of ['owner','manager','contributor']) assert.equal(await routePermission(people(role),file,'POST',company,'p'),'allowed',role);
 assert.equal(await routePermission(people('viewer'),file,'POST',company,'p'),'refused');
 assert.equal(await routePermission(people(null),file,'POST',company,'p'),'refused');
 // Only a write exists: any other method asks for the strongest Role.
 assert.equal(await routePermission(people('contributor'),file,'GET',company,'p'),'refused');
});

test('Nudge dispatcher asks the Engine for one dispatcher tick, and answers only that it asked', async () => {
 const fake=await engineServing(company);
 try {
  const waiting=fake.settings.kanban.task({title:'Draft the newsletter',status:'ready',assignee:'ag-3b0000000000000000000000000000aa'}).id;
  assert.equal(fake.settings.kanban.tasks.find(task=>task.id===waiting).status,'ready');
  const ticks=fake.settings.kanban.ticks??0;
  const done=await nudgeCompanyDispatcher(reader,{company});
  assert.deepEqual(done,{state:'asked'});
  assert.equal(fake.settings.kanban.ticks,ticks+1);
  const asked=fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban/dispatch'));
  assert.deepEqual(asked.map(request=>request.method),['POST']);
  assert.equal(asked[0].authorization,`Bearer ${fake.settings.key}`);
  // The answer names no Task the tick started, no profile, no address, no key.
  const sent=JSON.stringify(done);
  for(const secret of [waiting,fake.settings.key,fake.address,fake.managementAddress]) assert.ok(!sent.includes(secret),secret);
 } finally { await fake.close(); }
});

test('Nudge dispatcher says why it could not: no Company, no Engine, an Engine that does not answer', async () => {
 assert.deepEqual(await nudgeCompanyDispatcher(reader,{company:'nope'}),{state:'invalid'});
 await withNoEngine(company,async()=>{ assert.deepEqual(await nudgeCompanyDispatcher(reader,{company}),{state:'noEngine'}); });
 const fake=await engineServing(company);
 try {
  await fake.close();
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company}),{state:'unreachable'});
 } finally { await fake.close().catch(()=>{}); }
});

// #3103: the tick is the board the Member chose (#2162), never the default board in its place. One ready Task with an
// Agent waits on each of three boards; each nudge starts only its own board's Task, in any order and on a second visit.
test('Nudge dispatcher asks for the tick on the board named, and only that board\'s Task starts', async () => {
 const fake=await engineServing(company);
 try {
  const agent='ag-3b0000000000000000000000000000aa';
  fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'}); fake.settings.kanban.makeBoard({slug:'content',name:'Content'});
  const on=slug=>fake.settings.kanban.on(slug);
  const waiting=Object.fromEntries(['default','launch','content'].map(slug=>[slug,on(slug).task({title:`Work on ${slug}`,status:'ready',assignee:agent}).id]));
  const status=slug=>on(slug).tasks.find(task=>task.id===waiting[slug]).status;
  const dispatches=()=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban/dispatch')).map(request=>String(request.path));
  const states=()=>Object.fromEntries(['default','launch','content'].map(slug=>[slug,status(slug)]));
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'launch'}),{state:'asked'});
  assert.deepEqual(dispatches(),['/api/plugins/kanban/dispatch?board=launch']);
  assert.deepEqual(states(),{default:'ready',launch:'running',content:'ready'});
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'content'}),{state:'asked'});
  assert.deepEqual(states(),{default:'ready',launch:'running',content:'running'});
  // A second visit to Launch starts the Task waiting there now, and still nothing on the default board.
  const again=on('launch').task({title:'More launch work',status:'ready',assignee:agent}).id;
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'launch'}),{state:'asked'});
  assert.equal(on('launch').tasks.find(task=>task.id===again).status,'running');
  assert.equal(status('default'),'ready');
  // The default board, named or by default, is the default board.
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'default'}),{state:'asked'});
  assert.equal(status('default'),'running');
  assert.deepEqual(dispatches(),['launch','content','launch','default'].map(slug=>`/api/plugins/kanban/dispatch?board=${slug}`));
 } finally { await fake.close(); }
});

test('a board that is not one the Engine reads, or no longer has, dispatches nothing and is not called asked', async () => {
 const fake=await engineServing(company);
 try {
  const agent='ag-3b0000000000000000000000000000aa';
  const waiting=fake.settings.kanban.task({title:'Default work',status:'ready',assignee:agent}).id;
  fake.settings.kanban.makeBoard({slug:'old',name:'Old'}); fake.settings.kanban.removeBoard('old');
  // A slug the Engine would not read is refused before the Engine is asked.
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'Not a slug!'}),{state:'invalid'});
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:null}),{state:'invalid'});
  // A board the Engine does not have (never made, or archived) is its 404: no tick, and no default board in its place.
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'nowhere'}),{state:'missing'});
  assert.deepEqual(await nudgeCompanyDispatcher(reader,{company,board:'old'}),{state:'missing'});
  assert.equal(fake.settings.kanban.ticks??0,0);
  assert.equal(fake.settings.kanban.tasks.find(task=>task.id===waiting).status,'ready');
  assert.deepEqual(fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban/dispatch')).map(request=>String(request.path)),
   ['/api/plugins/kanban/dispatch?board=nowhere','/api/plugins/kanban/dispatch?board=old']);
 } finally { await fake.close(); }
});
