import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard } from '../lib/company-board.mjs';
import { deleteCompanyBoard, exportCompanyBoard, importCompanyBoard, makeCompanyBoard, readCompanyBoards, renameCompanyBoard } from '../lib/company-boards.mjs';

// Spec #2118 (#2162): a Company's boards, made, renamed, deleted, exported and imported as the pinned Engine allows, each
// act on its own board and written in the Activity log under the person's name. The board a person reads is their own
// browser's choice: every Kanban call carries it as `board`, and gtmworks never calls the Engine's /boards/{slug}/switch.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const me='20000000-0000-0000-0000-000000000001';
const people=[{person_id:me,role:'owner',people:{name:'Omar Abdo'}}];
const agent={agent:me,name:'Lead',profile:companyProfile,main:true};
/** The reader's own session: the Company's Engine, its Agents, its rows beside the Tasks, its Members, and log_board_act. */
function reader(logged=[]) {
 return {rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile]}],error:null};
  if(name==='company_app_agents') return {data:[agent],error:null};
  if(name==='log_board_act') { logged.push(args); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  const answer=table==='kanban_cards'?{data:[],error:null}:table==='members'?{data:people,error:null}:{data:null,error:{message:`unexpected ${table}`}};
  const read={select:()=>read,eq:()=>read,not:()=>read,is:()=>read,then:(done,failed)=>Promise.resolve(answer).then(done,failed)};
  return read;
 }};
}
const kanbanPaths=fake=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/plugins/kanban')).map(request=>String(request.path));

test('the boards list is the Engine\'s own, each by its name and how many live Tasks it holds', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
  fake.settings.kanban.on('launch').task({title:'Plan the launch',status:'todo'});
  fake.settings.kanban.on('launch').task({title:'Old launch note',status:'archived'});
  const read=await readCompanyBoards(reader(),{company});
  assert.equal(read.state,'found');
  assert.deepEqual(read.boards.map(board=>[board.slug,board.name,board.total]),[['default','Default',0],['launch','Launch',1]]);
 } finally { await fake.close(); }
});

test('a person reads the board they chose, and every Kanban call carries its slug while switch is never called', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
  const task=fake.settings.kanban.on('launch').task({title:'Plan the launch',status:'ready'}).id;
  const read=await readCompanyBoard(reader(),{company,me,board:'launch'});
  assert.equal(read.state,'found');
  assert.deepEqual(read.cards.map(card=>card.id),[task]);
  const paths=kanbanPaths(fake);
  assert.ok(paths.length>=2);
  for(const path of paths) assert.match(path,/[?&]board=launch(?:&|$)/,path);
  assert.ok(!paths.some(path=>path.includes('/switch')),'the Engine\'s current board is never switched');
 } finally { await fake.close(); }
});

test('make, rename, export, import and delete each reach the Engine on the board they name and write the Activity log', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged);
 try {
  const made=await makeCompanyBoard(db,{company,slug:'launch',name:'  Launch  '});
  assert.equal(made.state,'made');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_made',slug:'launch',name:'Launch',old_name:null});

  const renamed=await renameCompanyBoard(db,{company,board:'launch',name:'Product launch'});
  assert.equal(renamed.state,'renamed');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_renamed',slug:'launch',name:'Product launch',old_name:'Launch'});

  fake.settings.kanban.on('launch').task({title:'Plan the launch',status:'todo'});
  const exported=await exportCompanyBoard(db,{company,board:'launch'});
  assert.equal(exported.state,'exported');
  const archive=new Uint8Array(await new Response(exported.body).arrayBuffer());
  assert.ok(archive.byteLength>0);
  assert.deepEqual(logged.at(-1),{c:company,act:'board_exported',slug:'launch',name:'Product launch',old_name:null});
  await exported.engine.boards.removeArchive(exported.path);

  const imported=await importCompanyBoard(db,{company,file:{body:archive}});
  assert.equal(imported.state,'imported');
  assert.equal(imported.board.slug,'launch-2');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_imported',slug:'launch-2',name:'Product launch',old_name:null});

  const deleted=await deleteCompanyBoard(db,{company,board:'launch',name:'Product launch'});
  assert.equal(deleted.state,'deleted');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_deleted',slug:'launch',name:'Product launch',old_name:null});
  assert.equal(fake.settings.kanban.on('launch'),null);
  const paths=kanbanPaths(fake);
  assert.ok(!paths.some(path=>path.includes('/switch')),'the Engine\'s current board is never switched');
  // A board act names the board in its own path; every other Kanban call names the chosen board in its query.
  for(const path of paths.filter(path=>!path.startsWith('/api/plugins/kanban/boards'))) assert.match(path,/[?&]board=launch(?:&|$)/,path);
 } finally { await fake.close(); }
});

test('the Engine\'s default board cannot be deleted, and an empty name or a bad slug is refused before the Engine', async () => {
 const fake=await engineServing(company);
 try {
  assert.equal((await deleteCompanyBoard(reader(),{company,board:'default',name:'Default'})).state,'invalid');
  assert.equal((await makeCompanyBoard(reader(),{company,slug:'Not A Slug',name:'Launch'})).state,'invalid');
  assert.equal((await makeCompanyBoard(reader(),{company,slug:'launch',name:'  '})).state,'invalid');
  assert.equal((await renameCompanyBoard(reader(),{company,board:'launch',name:'  '})).state,'invalid');
  assert.deepEqual(kanbanPaths(fake),[]);
 } finally { await fake.close(); }
});
