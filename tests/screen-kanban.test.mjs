import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { companyAsked } from './screen-asked.mjs';

// #5788: what the Kanban board and New task are drawn from is one read, which their page calls and GET /api/screens/kanban
// and GET /api/screens/new-task answer.
const kanban=(await import('../app/api/screens/kanban/route.ts')).GET, newTask=(await import('../app/api/screens/new-task/route.ts')).GET;
const {boardPath,boardScreen}=await import('../app/c/[slug]/[[...section]]/board-screen-read.ts');
const {routePermissions}=await import('../lib/route-permissions.mjs');

const place=await companyAsked(); const {company,people,addons,down,engine}=place;
after(()=>engine.close());
beforeEach(()=>{ addons.length=0; });
const screens=/** @type {const} */([['work/kanban',kanban],['work/new',newTask]]), board='/c/saltmarsh/work/kanban';
const go=(/** @type {string} */ to)=>({status:200,cache:'no-store',body:{kind:'go',to}}), signIn=(/** @type {string} */ back)=>go(`/sign-in?next=${encodeURIComponent(back)}`);

test('each route is in the permission table',()=>{ for(const screen of ['kanban','new-task']) assert.deepEqual(routePermissions[`app/api/screens/${screen}/route.ts`],{GET:'public'}); });

test('each Role is answered what its board offers, and New task is the board with its form open',async()=>{
 for(const [path,route] of screens) for(const [role,writer,manager,admin] of /** @type {const} */([['owner',true,true,true],['manager',true,true,false],['contributor',true,false,false],['viewer',false,false,false]]))
  assert.deepEqual(await place.ask(route,role,'?slug=saltmarsh'),{status:200,cache:'no-store',body:{kind:'screen',person:people[role],
   data:{company,name:'Saltmarsh',creating:path==='work/new',writer,manager,admin,plan:null}}},`${path} ${role}`);
});

test('the board names the Plan board while its Add-on is on, and is drawn without it when that is not read',async()=>{
 addons.push('plan-board');
 for(const [path,route] of screens) {
  const plan=async()=>{ const {status,body}=await place.ask(route,'viewer','?slug=saltmarsh'); return [status,body.data.plan]; };
  assert.deepEqual(await plan(),[200,'/c/saltmarsh/plan'],path);
  down.add('addons_on'); try { assert.deepEqual(await plan(),[200,null],path); } finally { down.delete('addons_on'); }
 }
});

test('a signed-out reader is sent to sign in, with the way back to the Task and the board they asked for',async()=>{
 for(const [path,route] of screens) for(const [query,kept] of [['',''],['&card=t_1','?card=t_1'],['&board=launch','?board=launch'],['&board=launch&card=t_1&refused=x','?card=t_1&board=launch'],['&card=t_1&card=t_2','']])
  assert.deepEqual(await place.ask(route,null,`?slug=saltmarsh${query}`),signIn(`/c/saltmarsh/${path}${kept}`),`${path} ${query}`);
});

test('an old address of the board is sent on to it, a Task\'s own once its reader is known',async()=>{
 const asked=(/** @type {string|null} */ who,/** @type {string} */ query)=>place.ask(kanban,who,`?slug=saltmarsh&path=${query}`);
 for(const who of ['viewer',null]) {
  assert.deepEqual(await asked(who,'projects&card=t_1'),go(board));
  assert.deepEqual(await asked(who,'work/board'),go(board));
  assert.deepEqual(await asked(who,'work/board&card=t_1&board=launch'),go(`${board}?card=t_1`));
 }
 assert.deepEqual(await asked('viewer','work/board/12'),go(board));
 assert.deepEqual(await asked(null,'work/board/12'),signIn('/c/saltmarsh/work/board/12'));
 assert.deepEqual((await asked('stranger','work/board/12')).body,{kind:'missing'});
});

test('an address that is none of the board\'s is "not found", and its page leaves it to the other sections',async()=>{
 assert.deepEqual((await place.ask(kanban,'owner','?slug=saltmarsh&path=work/other')).body,{kind:'missing'});
 assert.deepEqual(['work/kanban','work/new','work/board','work/board/12','projects','work','work/boards','work/kanban/1','approvals','chats'].filter(boardPath),['work/kanban','work/new','work/board','work/board/12','projects']);
});

test('a removed Member is sent where they are told so',async()=>{
 for(const [path,route] of screens) assert.deepEqual(await place.ask(route,'left','?slug=saltmarsh'),go('/no-company?removed=Saltmarsh'),path);
});

test('a person of another Company, and an address of none, is "not found"',async()=>{
 for(const [path,route] of screens) for(const query of ['?slug=saltmarsh','?slug=nowhere','']) assert.deepEqual(await place.ask(route,'stranger',query),{status:200,cache:'no-store',body:{kind:'missing'}},`${path} ${query}`);
});

test('a read that failed is 503, and never signed out or "not found"',async t=>{
 t.mock.method(console,'error',()=>{});
 for(const [path,route] of screens) for(const name of ['session_person','companies','members']) {
  down.add(name);
  try { assert.deepEqual(await place.ask(route,'owner','?slug=saltmarsh'),{status:503,cache:'no-store',body:{error:'screenUnread'}},`${path} ${name}`); } finally { down.delete(name); }
 }
});

test('every value of each read is one JSON carries unchanged',async()=>{
 for(const on of [false,true]) { if(on) addons.push('plan-board');
  for(const who of ['owner','manager','contributor','viewer','left','stranger',null]) for(const path of ['work/kanban','work/new','work/board','work/board/12','projects']) {
   const read=await place.as(who,()=>boardScreen({slug:'saltmarsh',path,card:'t_1',board:undefined}));
   assert.deepStrictEqual(JSON.parse(JSON.stringify(read)),read,`${who} ${path}`);
  } }
});

test('neither read asks for a Company\'s Tasks or its Engine: the browser does, after the page has drawn',async()=>{
 for(const [path,route] of screens) { await place.ask(route,'owner','?slug=saltmarsh'); assert.deepEqual(place.asked().filter(name=>/agent|card|board|connection/.test(name)),[],path); }
});
