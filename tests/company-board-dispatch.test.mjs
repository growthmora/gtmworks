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
