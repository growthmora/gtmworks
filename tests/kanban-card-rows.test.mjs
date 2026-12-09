import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { keepKanbanCards } from '../lib/kanban-card-rows.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';

// Spec #831 (#836, #2162): gtmworks keeps a row beside a Card only while the Card is a task on that Card's board of its
// Company's Engine. A row whose task is gone from its board is forgotten by the worker's slow check for drift (ADR 0031
// item 4), never on a page read: one pass every five minutes, an archived Card's row kept, a row of a board archived
// whole left because that board cannot be read, and an Engine that does not answer left alone.
const [rs,aleem]=['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'];
// The worker's database: each Company's and board's rows by task id, and the rows it was told to forget.
const database=(/** @type {Record<string,{board:string,tasks:string[]}[]>} */ rows)=>{
 const forgotten=/** @type {{c:string,board:string,tasks:string[]}[]} */([]);
 return {forgotten,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  if(name==='kanban_card_boards') return {data:Object.entries(rows).flatMap(([company_id,boards])=>boards.map(({board,tasks})=>({company_id,board,tasks}))),error:null};
  if(name==='forget_kanban_cards') {
   forgotten.push(args);
   const board=rows[args.c]?.find(one=>one.board===args.board);
   if(board) board.tasks=board.tasks.filter(task=>!args.tasks.includes(task));
   return {data:args.tasks.length,error:null};
  }
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
};
const fresh=()=>({memory:{drift:0},health:upkeepSchedule()});

test('a row whose task is gone from its board is forgotten; one of a Card still there, archived or not, stays in its board', async () => {
 const fake=await engineServing(rs);
 engineRecord(aleem,{address:'http://127.0.0.1:9'});
 try {
  const kept=fake.settings.kanban.task({title:'December ad copy',status:'ready'}).id;
  const archived=fake.settings.kanban.task({title:'Old webinar',status:'archived'}).id;
  // A Task on another of the Company's boards is still the Engine's, so its row stays too (#2162).
  fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
  const other=fake.settings.kanban.on('launch').task({title:'Plan the launch',status:'todo'}).id;
  const db=database({[rs]:[{board:'default',tasks:[kept,archived,'t_gone0001']},{board:'launch',tasks:[other,'t_gone0002']}],[aleem]:[{board:'default',tasks:['t_aleem001']}]});
  assert.deepEqual(await keepKanbanCards(db,{...fresh(),now:()=>1_000_000}),{forgotten:2});
  assert.deepEqual(db.forgotten,[{c:rs,board:'default',tasks:['t_gone0001']},{c:rs,board:'launch',tasks:['t_gone0002']}]);
  // The Engine was only read, and its delete never asked for.
  const asked=fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban'));
  assert.deepEqual(asked.map(request=>`${request.method} ${request.path}`),['GET /api/plugins/kanban/boards?include_archived=true',
   'GET /api/plugins/kanban/board?include_archived=true&board=default','GET /api/plugins/kanban/board?include_archived=true&board=launch']);
 } finally { await fake.close(); }
});

test('a row of an archived board is left as it is, and one of a board removed for good is forgotten', async () => {
 const fake=await engineServing(rs);
 try {
  fake.settings.kanban.makeBoard({slug:'frozen',name:'Frozen'});
  const held=fake.settings.kanban.on('frozen').task({title:'Frozen task',status:'todo'}).id;
  fake.settings.kanban.removeBoard('frozen',false);
  const db=database({[rs]:[{board:'frozen',tasks:[held,'t_gone0003']}]});
  assert.deepEqual(await keepKanbanCards(db,{...fresh(),now:()=>1_000_000}),{forgotten:0});
  assert.deepEqual(db.forgotten,[],'an archived board cannot be read, so none of its rows is forgotten');
  // A board removed for good took its Tasks with it: its rows go too.
  fake.settings.kanban.makeBoard({slug:'gone',name:'Gone'});
  fake.settings.kanban.removeBoard('gone',true);
  db.forgotten.length=0;
  const removed=database({[rs]:[{board:'gone',tasks:['t_gone0004','t_gone0005']}]});
  assert.deepEqual(await keepKanbanCards(removed,{...fresh(),now:()=>2_000_000}),{forgotten:2});
  assert.deepEqual(removed.forgotten,[{c:rs,board:'gone',tasks:['t_gone0004','t_gone0005']}]);
 } finally { await fake.close(); }
});

test('the check runs once every five minutes, not on every pass', async () => {
 const fake=await engineServing(rs);
 try {
  const db=database({[rs]:[{board:'default',tasks:['t_gone0001']}]});
  const options=fresh(); let clock=1_000_000; const now=()=>clock;
  await keepKanbanCards(db,{...options,now});
  assert.equal(db.forgotten.length,1);
  db.forgotten.length=0;
  const rows=database({[rs]:[{board:'default',tasks:['t_gone0002']}]});
  clock+=299_000;
  assert.deepEqual(await keepKanbanCards(rows,{...options,now}),{forgotten:0});
  assert.deepEqual(rows.forgotten,[],'nothing is asked before its five minutes');
  clock+=1_000;
  assert.deepEqual(await keepKanbanCards(rows,{...options,now}),{forgotten:1});
 } finally { await fake.close(); }
});

test('an Engine that does not answer, or refuses its key, forgets nothing, and is left alone a while', async () => {
 const fake=await engineServing(rs);
 try {
  const db=database({[rs]:[{board:'default',tasks:['t_gone0001']}]});
  fake.settings.managementStatus=503;
  assert.deepEqual(await keepKanbanCards(db,fresh()),{forgotten:0});
  fake.settings.managementStatus=401;
  assert.deepEqual(await keepKanbanCards(db,fresh()),{forgotten:0});
  assert.deepEqual(db.forgotten,[]);
  // After a failure the Engine waits its turn in the upkeep's schedule.
  fake.settings.managementStatus=200;
  const health=upkeepSchedule({now:()=>0});
  health.failed(fake.address);
  const before=fake.settings.managementRequests.length;
  assert.deepEqual(await keepKanbanCards(db,{memory:{drift:0},health}),{forgotten:0});
  assert.equal(fake.settings.managementRequests.length,before,'an Engine waiting out its failure is not asked');
 } finally { await fake.close(); }
});
