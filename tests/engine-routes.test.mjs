import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fakeHermes } from './fake-hermes.mjs';
import { assertNoCardDeleted, routesAsked, routesLog } from './engine-routes.mjs';

// Spec #831 (#842): a Card is archived, never deleted. Every fake Engine of a run writes each route it is asked for to
// the run's one log, and the browser suite's global teardown fails the run when any of them was asked for the Engine's
// delete of a task.
const ask=(fake,method,path)=>fetch(`${fake.managementAddress}${path}`,{method,headers:{Authorization:`Bearer ${fake.settings.key}`}});

test('every route a fake is asked for reaches the run\'s log, and a delete of a task fails the run', async () => {
 delete process.env.GTMWORKS_ENGINE_ROUTES;
 const log=routesLog();
 const fake=await fakeHermes();
 try {
  const card=fake.settings.kanban.task({title:'Old webinar',status:'done'}).id;
  await ask(fake,'GET','/api/plugins/kanban/board?include_archived=true');
  await ask(fake,'GET','/api/plugins/kanban/board');
  assert.deepEqual(routesAsked(log),['GET /api/plugins/kanban/board']);
  assert.doesNotThrow(()=>assertNoCardDeleted(routesLog()));
  delete process.env.GTMWORKS_ENGINE_ROUTES;
  const next=routesLog();
  const deleted=await ask(fake,'DELETE',`/api/plugins/kanban/tasks/${card}`);
  assert.equal(deleted.status,200);
  assert.equal(fake.settings.kanban.tasks.length,0);
  assert.throws(()=>assertNoCardDeleted(next),new RegExp(`DELETE /api/plugins/kanban/tasks/${card}`));
  assert.equal(existsSync(next),false);
 } finally { await fake.close(); delete process.env.GTMWORKS_ENGINE_ROUTES; }
});

// #2161: a spec of the delete route, which an Administrator or a Manager uses to delete a Task for good, allows its fake's deletes; a delete by
// any fake that did not allow it still fails the run.
test('a delete of a task a spec allowed is no route the run fails on', async () => {
 delete process.env.GTMWORKS_ENGINE_ROUTES;
 const log=routesLog();
 const fake=await fakeHermes();
 try {
  const card=fake.settings.kanban.task({title:'Old webinar',status:'done'}).id;
  fake.settings.taskDeletesAllowed=true;
  const deleted=await ask(fake,'DELETE',`/api/plugins/kanban/tasks/${card}?board=default`);
  assert.equal(deleted.status,200);
  assert.deepEqual(await deleted.json(),{deleted:true,task_id:card});
  assert.deepEqual(routesAsked(log),[]);
  assert.doesNotThrow(()=>assertNoCardDeleted(log));
  // A Task it does not hold is the Engine's 404, in its own words.
  const missing=await ask(fake,'DELETE',`/api/plugins/kanban/tasks/${card}`);
  assert.deepEqual([missing.status,await missing.json()],[404,{detail:`task ${card} not found`}]);
 } finally { await fake.close(); delete process.env.GTMWORKS_ENGINE_ROUTES; }
});
