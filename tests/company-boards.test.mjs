import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readCompanyBoard, readCompanyCards } from '../lib/company-board.mjs';
import { archiveCompanyBoard, editCompanyBoard, exportCompanyBoard, importCompanyBoard, makeCompanyBoard, readCompanyBoards, readCompanyBoardStart } from '../lib/company-boards.mjs';

// Spec #2118 (#2162): a Company's boards, made, renamed, deleted, exported and imported as the pinned Engine allows, each
// act on its own board and written in the Activity log under the person's name. The board a person reads is their own
// browser's choice: every Kanban call carries it as `board`, and gtmworks never calls the Engine's /boards/{slug}/switch.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const me='20000000-0000-0000-0000-000000000001';
const people=[{person_id:me,role:'owner',people:{name:'Omar Hale'}}];
const agent={agent:me,name:'Lead',profile:companyProfile,main:true};
/** The reader's own session: the Company's Engine, its Agents, its rows beside the Tasks, its Members, and log_board_act. */
function reader(logged=[],{logFails=false,rows=[]}={}) {
 return {rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile]}],error:null};
  if(name==='company_app_agents') return {data:[agent],error:null};
  if(name==='log_board_act') { if(logFails) return {data:null,error:{message:'the log refused it'}}; logged.push(args); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  const answer=table==='kanban_cards'?{data:rows,error:null}:table==='members'?{data:people,error:null}:{data:null,error:{message:`unexpected ${table}`}};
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
  // The orchestration settings are the whole Engine's, on every board (#4908): that call names none.
  for(const path of paths.filter(path=>path!=='/api/plugins/kanban/orchestration')) assert.match(path,/[?&]board=launch(?:&|$)/,path);
  assert.ok(!paths.some(path=>path.includes('/switch')),'the Engine\'s current board is never switched');
 } finally { await fake.close(); }
});

test('every board\'s read marks the Tasks the reader made, and no other person\'s (#4908)', async () => {
 const fake=await engineServing(company);
 try {
  const mine=fake.settings.kanban.task({title:'Launch email',status:'done',assignee:companyProfile}).id;
  const theirs=fake.settings.kanban.task({title:'Price page',status:'done',assignee:companyProfile}).id;
  const agents=fake.settings.kanban.task({title:'Found by an Agent',status:'done',assignee:companyProfile}).id;
  const rows=[{task_id:mine,made_by:me},{task_id:theirs,made_by:'20000000-0000-0000-0000-000000000009'}];
  const read=await readCompanyCards(reader([],{rows}),{company,me});
  assert.deepEqual(new Map(read.cards.map(card=>[card.id,card.made])),new Map([[mine,true],[theirs,undefined],[agents,undefined]]));
 } finally { await fake.close(); }
});

test('what waits on the reader is read from every board, each Card naming its board, whichever board the browser chose (#3338)', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.kanban.makeBoard({slug:'nile',name:'Nile Academy'});
  const here=fake.settings.kanban.task({title:'Plan the launch',status:'blocked'}).id;
  const there=fake.settings.kanban.on('nile').task({title:'The client asked which month',status:'blocked'}).id;
  const read=await readCompanyCards(reader(),{company,me});
  assert.equal(read.state,'found');
  assert.deepEqual(read.boards.map(board=>[board.slug,board.name]),[['default','Default'],['nile','Nile Academy']]);
  // Both Cards wait on the reader: the one on another board is not missed, and it names that board.
  const waiting=read.cards.filter(card=>card.waits?.mine).map(card=>[card.id,card.board?.slug,card.board?.name]).sort();
  assert.deepEqual(waiting,[[there,'nile','Nile Academy'],[here,'default','Default']].sort());
  // Every board's read names its own board on the Engine, and the Engine's current board is never switched.
  const paths=kanbanPaths(fake);
  for(const path of paths.filter(path=>path.startsWith('/api/plugins/kanban/board?'))) assert.match(path,/[?&]board=(?:default|nile)(?:&|$)/,path);
  assert.ok(!paths.some(path=>path.includes('/switch')),'the Engine\'s current board is never switched');
  // One answered: the other still waits, so the count is one, never none.
  fake.settings.kanban.on('nile').status(there,'ready');
  const after=await readCompanyCards(reader(),{company,me});
  assert.deepEqual(after.cards.filter(card=>card.waits?.mine).map(card=>card.id),[here]);
  // A board the Engine does not answer leaves the read whole without Cards, for the screens to keep their last good one.
  fake.settings.managementStatus=503;
  assert.notEqual((await readCompanyCards(reader(),{company,me})).state,'found');
 } finally { fake.settings.managementStatus=null; await fake.close(); }
});

test('a board made under a slug the Engine already holds is refused and writes no Activity row', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged);
 try {
  fake.settings.kanban.makeBoard({slug:'launch',name:'Launch'});
  for(const slug of ['default','launch']) assert.deepEqual(await makeCompanyBoard(db,{company,slug,name:'Another name'}),{state:'taken'},slug);
  assert.deepEqual(logged,[],'no board_made row for a board nobody made');
  assert.ok(!fake.settings.managementRequests.some(request=>request.method==='POST'&&String(request.path).startsWith('/api/plugins/kanban/boards')),'the Engine is not asked to make it');
  assert.equal((await readCompanyBoards(db,{company})).boards.find(board=>board.slug==='launch')?.name,'Launch','the name already held stays');
  assert.equal((await makeCompanyBoard(db,{company,slug:'second',name:'Second'})).state,'made');
  assert.equal(logged.length,1);
 } finally { await fake.close(); }
});

test('make, rename, export, import and archive each reach the Engine on the board they name and write the Activity log', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged);
 try {
  const made=await makeCompanyBoard(db,{company,slug:'launch',name:'  Launch  '});
  assert.equal(made.state,'made');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_made',slug:'launch',name:'Launch',old_name:null});

  const renamed=await editCompanyBoard(db,{company,board:'launch',name:'Product launch'});
  assert.equal(renamed.state,'edited');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_renamed',slug:'launch',name:'Product launch',old_name:'Launch'});

  fake.settings.kanban.on('launch').task({title:'Plan the launch',status:'todo'});
  const exported=await exportCompanyBoard(db,{company,board:'launch',me});
  assert.equal(exported.state,'exported');
  const archive=new Uint8Array(await new Response(exported.body).arrayBuffer());
  assert.ok(archive.byteLength>0);
  assert.deepEqual(logged.at(-1),{c:company,act:'board_exported',slug:'launch',name:'Product launch',old_name:null});
  await exported.engine.boards.removeArchive(exported.path);

  const imported=await importCompanyBoard(db,{company,file:{body:archive}});
  assert.equal(imported.state,'imported');
  assert.equal(imported.board.slug,'launch-2');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_imported',slug:'launch-2',name:'Product launch',old_name:null});

  const archived=await archiveCompanyBoard(db,{company,board:'launch',name:'Product launch'});
  assert.equal(archived.state,'archived');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_archived',slug:'launch',name:'Product launch',old_name:null});
  assert.equal(fake.settings.kanban.on('launch'),null);
  // Archived, never deleted (#4908): the Engine keeps the board's files, so the one call names no `delete`.
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='DELETE'&&String(request.path).includes('/kanban/boards/')).map(request=>request.path),['/api/plugins/kanban/boards/launch']);
  assert.ok(fake.settings.kanban.archivedBoards.has('launch'));
  assert.ok(!(await readCompanyBoards(db,{company})).boards.some(board=>board.slug==='launch'),'it leaves the list');
  const paths=kanbanPaths(fake);
  assert.ok(!paths.some(path=>path.includes('/switch')),'the Engine\'s current board is never switched');
  // A board act names the board in its own path; every other Kanban call names the chosen board in its query.
  for(const path of paths.filter(path=>!path.startsWith('/api/plugins/kanban/boards'))) assert.match(path,/[?&]board=launch(?:&|$)/,path);
 } finally { await fake.close(); }
});

test('the Engine\'s default board cannot be archived, and an empty name or a bad slug is refused before the Engine', async () => {
 const fake=await engineServing(company);
 try {
  assert.equal((await archiveCompanyBoard(reader(),{company,board:'default',name:'Default'})).state,'invalid');
  assert.equal((await makeCompanyBoard(reader(),{company,slug:'Not A Slug',name:'Launch'})).state,'invalid');
  assert.equal((await makeCompanyBoard(reader(),{company,slug:'launch',name:'  '})).state,'invalid');
  assert.equal((await editCompanyBoard(reader(),{company,board:'launch',name:'  '})).state,'invalid');
  assert.deepEqual(kanbanPaths(fake),[]);
 } finally { await fake.close(); }
});

test('a board the Engine never held writes no Activity row, and an act whose row did not write completes on its retry', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged); const noLog=reader(logged,{logFails:true});
 try {
  // An archive of a board that never was is not an act: no row under the person's name.
  assert.equal((await archiveCompanyBoard(db,{company,board:'never-was',name:'Never was'})).state,'missing');
  assert.deepEqual(logged,[]);
  // The Engine archives and the row does not write: the act answers failed, and its retry writes the one row it earned.
  await makeCompanyBoard(db,{company,slug:'gone',name:'Gone'});
  assert.equal((await archiveCompanyBoard(noLog,{company,board:'gone',name:'Gone'})).state,'failed');
  assert.equal(fake.settings.kanban.on('gone'),null);
  assert.deepEqual(logged.map(row=>row.act),['board_made']);
  assert.equal((await archiveCompanyBoard(db,{company,board:'gone',name:'Gone'})).state,'archived');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_archived',slug:'gone',name:'Gone',old_name:null});
  // A rename's row says the name before it: the Engine's own, never one the request makes up.
  await makeCompanyBoard(db,{company,slug:'rename-me',name:'Before'});
  assert.equal((await editCompanyBoard(db,{company,board:'rename-me',name:'After',was:'Never read'})).state,'edited');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_renamed',slug:'rename-me',name:'After',old_name:'Before'});
  assert.equal((await editCompanyBoard(noLog,{company,board:'rename-me',name:'Later',was:'After'})).state,'failed');
  assert.equal((await editCompanyBoard(db,{company,board:'rename-me',name:'Later',was:'After'})).state,'edited');
  assert.deepEqual(logged.at(-1),{c:company,act:'board_renamed',slug:'rename-me',name:'Later',old_name:'After'});
 } finally { await fake.close(); }
});

test('archiving a board stops the Agent working on one of its Tasks first', async () => {
 const fake=await engineServing(company);
 try {
  const db=reader();
  assert.equal((await makeCompanyBoard(db,{company,slug:'launch',name:'Launch'})).state,'made');
  const board=fake.settings.kanban.on('launch');
  const working=board.task({title:'Write the launch mail',status:'ready',assignee:companyProfile}).id;
  const waiting=board.task({title:'Send it',status:'blocked',assignee:companyProfile}).id;
  fake.settings.kanban.on('launch').dispatch();
  assert.equal((await archiveCompanyBoard(db,{company,board:'launch',name:'Launch'})).state,'archived');
  const paths=fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`);
  const stop=paths.findIndex(path=>path.startsWith(`POST /api/plugins/kanban/tasks/${working}/reclaim`));
  assert.ok(stop>=0&&stop<paths.findIndex(path=>path.startsWith('DELETE /api/plugins/kanban/boards/launch')),'its Run is ended before the board leaves');
  assert.ok(!paths.some(path=>path.includes(`/tasks/${waiting}/reclaim`)));
 } finally { await fake.close(); }
});

test('a board is exported whole or not at all: a Manager who cannot see one of its Tasks, live or archived, is refused before the Engine writes an archive', async () => {
 const fake=await engineServing(company);
 const hidden='ag-'+'a'.repeat(32), manager='20000000-0000-0000-0000-000000000002';
 const logged=[]; const all=reader(logged);
 // The Manager's session: the Company's Engine has one more Agent, which their list of Agents does not name.
 const db={rpc:async(name,args)=>name==='company_engine_target'?{data:[{profile:companyProfile,profiles:[companyProfile,hidden]}],error:null}:all.rpc(name,args),
  from:table=>{ const read=all.from(table); const answer={data:[{person_id:manager,role:'manager',people:{name:'Mona'}}],error:null}; return table==='members'?{...read,select:()=>read,eq:()=>read,then:(done,failed)=>Promise.resolve(answer).then(done,failed)}:read; }};
 const exports=()=>kanbanPaths(fake).filter(path=>path.includes('/export')).length;
 try {
  for(const slug of ['seen','live','kept']) fake.settings.kanban.makeBoard({slug,name:slug});
  for(const slug of ['seen','live','kept']) fake.settings.kanban.on(slug).task({title:'Lead\'s own',status:'todo',assignee:companyProfile});
  fake.settings.kanban.on('live').task({title:'Not for the Manager',status:'todo',assignee:hidden});
  fake.settings.kanban.on('kept').task({title:'Nor this one',status:'archived',assignee:hidden});
  for(const slug of ['live','kept']) assert.deepEqual(await exportCompanyBoard(db,{company,board:slug,me:manager}),{state:'unseen'},slug);
  assert.equal(exports(),0); assert.deepEqual(logged,[]);
  const seen=await exportCompanyBoard(db,{company,board:'seen',me:manager});
  assert.equal(seen.state,'exported','a board whose every Task they see is theirs to export');
  await seen.body.cancel(); await seen.engine.boards.removeArchive(seen.path);
 } finally { await fake.close(); }
});

test('an archived board\'s name can be used again: the new board is empty and has nothing of the old one but its name (#4908)', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged);
 try {
  fake.settings.kanban.folders.add('/work/old');
  assert.equal((await makeCompanyBoard(db,{company,slug:'launch',name:'Launch',description:'The spring one',icon:'🚀',folder:'/work/old'})).state,'made');
  fake.settings.kanban.on('launch').task({title:'Old work',status:'todo'});
  assert.equal((await archiveCompanyBoard(db,{company,board:'launch',name:'Launch'})).state,'archived');
  const again=await makeCompanyBoard(db,{company,slug:'launch',name:'Launch'});
  assert.equal(again.state,'made');
  const board=(await readCompanyBoards(db,{company,folders:true})).boards.find(one=>one.slug==='launch');
  assert.deepEqual(board,{slug:'launch',name:'Launch',description:'',icon:'',folder:'',project:null,total:0});
  assert.equal(fake.settings.kanban.on('launch').tasks.length,0);
  assert.deepEqual(logged.map(row=>row.act),['board_made','board_archived','board_made']);
 } finally { await fake.close(); }
});

test('a board keeps a description, an icon and a default work folder, set when it is made and changed later (#4908)', async () => {
 const fake=await engineServing(company);
 const logged=[]; const db=reader(logged);
 try {
  for(const path of ['/work/launch','/work/second']) fake.settings.kanban.folders.add(path);
  const made=await makeCompanyBoard(db,{company,slug:'launch',name:'Launch',description:' The spring one ',icon:'🚀',folder:'/work/launch'});
  assert.equal(made.state,'made');
  const read=async()=>(await readCompanyBoards(db,{company,folders:true})).boards.find(one=>one.slug==='launch');
  assert.deepEqual(await read(),{slug:'launch',name:'Launch',description:'The spring one',icon:'🚀',folder:'/work/launch',project:null,total:0});
  // The folder is a path on the server: a read that does not ask for it, a Viewer's, has none.
  assert.ok((await readCompanyBoards(db,{company})).boards.every(one=>!('folder' in one)));
  // Only what a change names is changed, and an emptied field is cleared.
  assert.equal((await editCompanyBoard(db,{company,board:'launch',description:'',folder:'/work/second'})).state,'edited');
  assert.deepEqual(await read(),{slug:'launch',name:'Launch',description:'',icon:'🚀',folder:'/work/second',project:null,total:0});
  assert.deepEqual(logged.at(-1),{c:company,act:'board_edited',slug:'launch',name:'Launch',old_name:null});
  // A folder that is not there, or no whole path, is said apart from any other refusal, and nothing is changed or logged.
  const before=logged.length;
  for(const folder of ['/work/not-there','work/launch']) assert.deepEqual(await editCompanyBoard(db,{company,board:'launch',folder}),{state:'folderInvalid'},folder);
  assert.deepEqual(await makeCompanyBoard(db,{company,slug:'third',name:'Third',folder:'/work/not-there'}),{state:'folderInvalid'});
  assert.equal(logged.length,before); assert.equal((await read()).folder,'/work/second');
  assert.equal((await editCompanyBoard(db,{company,board:'launch',icon:'far too long for an icon'})).state,'invalid');
  // A change that changes nothing writes nothing.
  assert.equal((await editCompanyBoard(db,{company,board:'launch',name:'Launch',icon:'🚀'})).state,'edited');
  assert.equal(logged.length,before);
 } finally { await fake.close(); }
});

test('a board takes a Project the Engine lists, and its folder with it (#4908)', async () => {
 const fake=await engineServing(company);
 const db=reader([]);
 try {
  assert.deepEqual((await readCompanyBoardStart(db,{company})).projects,[]);
  fake.settings.kanban.projects.push({id:'p_site',slug:'site',name:'The site',primary_path:'/work/site',icon:'',color:''});
  const start=await readCompanyBoardStart(db,{company});
  assert.deepEqual(start.projects,[{id:'p_site',name:'The site'}]);
  assert.equal((await makeCompanyBoard(db,{company,slug:'site',name:'Site',project:'p_site'})).state,'made');
  const board=(await readCompanyBoards(db,{company,folders:true})).boards.find(one=>one.slug==='site');
  assert.deepEqual([board.project,board.folder],[{id:'p_site',name:'The site'},'/work/site']);
  assert.equal((await editCompanyBoard(db,{company,board:'site',project:'p_gone'})).state,'invalid','a Project the Engine does not list');
  assert.equal((await editCompanyBoard(db,{company,board:'site',project:'',folder:''})).state,'edited');
  const cleared=(await readCompanyBoards(db,{company,folders:true})).boards.find(one=>one.slug==='site');
  assert.deepEqual([cleared.project,cleared.folder],[null,'']);
 } finally { await fake.close(); }
});

test('the board starts from the Engine\'s own defaults, or from Hermes\'s when the Engine does not say (#4908)', async () => {
 const fake=await engineServing(company);
 const db=reader([]);
 try {
  assert.deepEqual((await readCompanyBoardStart(db,{company})).defaults,{line:'',lanes:true,archived:false,markdown:true});
  Object.assign(fake.settings.kanban.config,{default_tenant:'shop',lane_by_profile:false,include_archived_by_default:true,render_markdown:false});
  assert.deepEqual((await readCompanyBoardStart(db,{company})).defaults,{line:'shop',lanes:false,archived:true,markdown:false});
  fake.settings.managementStatus=503;
  assert.equal((await readCompanyBoardStart(db,{company})).state,'unreachable');
 } finally { fake.settings.managementStatus=null; await fake.close(); }
});

test('an import says when the Engine changed the board\'s name and what it left out, in no words of the Engine\'s (#4908)', async () => {
 const fake=await engineServing(company);
 const db=reader([]);
 try {
  await makeCompanyBoard(db,{company,slug:'launch',name:'Launch'});
  const exported=await exportCompanyBoard(db,{company,board:'launch',me});
  const body=new Uint8Array(await new Response(exported.body).arrayBuffer());
  fake.settings.kanban.importWarnings=['2 attachment record(s) dropped — the files were not in the archive','1 task(s) moved to triage — their workspace was a directory or git worktree on the exporting machine and needs to be pointed somewhere on this one','a new warning naming /opt/data/kanban'];
  const imported=await importCompanyBoard(db,{company,file:{body}});
  assert.equal(imported.state,'imported');
  assert.deepEqual(imported.renamed,{from:'launch',to:'launch-2'});
  assert.deepEqual(imported.warnings,[{kind:'files',count:2},{kind:'triage',count:1},{kind:'other'}]);
  assert.doesNotMatch(JSON.stringify(imported),/opt\/data|worktree/);
  fake.settings.kanban.importWarnings=[];
  const kept=await importCompanyBoard(db,{company,file:{body,slug:'elsewhere'}});
  assert.deepEqual([kept.renamed,kept.warnings],[null,[]]);
 } finally { await fake.close(); }
});
