import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { request } from 'node:http';
import { planBoardLabels, planBoardTokens, labelsFile, tokensFile } from '../scripts/plan-board-tokens.mjs';
import { frameReader } from '../addons/plan-board/frames.mjs';
import { planBoardServer, boardName, cardEmail, version } from '../addons/plan-board/app.mjs';
import { qrModules, qrPath } from '../addons/plan-board/public/qr.mjs';
import { Refused } from '../addons/plan-board/refused.mjs';
import { reactions, quickReactions, mentionsIn, longestComment } from '../addons/plan-board/comments.mjs';
import '../addons/plan-board/public/markdown.js';
import { imageType } from '../addons/plan-board/files.mjs';
import { assetsPath, fileAt, modulesRun, pageScript, sheetsIn } from '../addons/plan-board/assets.mjs';
import { activityKinds, boardSettings, cameThroughGate, companyNameOf, contractPath, photoHeaders, visitorPath } from '../addons/plan-board/contract.mjs';
import { mayAdd, mayComment } from '../addons/plan-board/db.mjs';
import { boardMenuStore } from '../addons/plan-board/store/board-menu.mjs';
import { mirrorsOfBoard } from '../addons/plan-board/store/activity.mjs';
import { cardRead, mirrored } from '../addons/plan-board/store/rows.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { contractHash } from '../addons/plan-board/contract-hash.mjs';
import { ownAddress } from './lane.mjs';
import { until } from './until.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// The Plan board Add-on (#1366, ADR 0045) as a running program: it answers only what came through gtmworks's gate, which
// carries the install's gate key and who the person is, and gives the missing page to anything else, on a page, an API
// route and a socket.
const key=randomBytes(32).toString('hex');
// The port the OS hands the server (#2150), so files running at once never take each other's.
let port;
const person='20000000-0000-0000-0000-000000000004', company='10000000-0000-0000-0000-000000000001';
const otherCompany='10000000-0000-0000-0000-000000000003';
// The Add-on's boards, held here in place of its schema (addons/plan-board/db.mjs, which the browser spec and the install
// proof drive on the real database): a board of this Company and one of another.
// The embeds' cards are due a year after the test runs, never on a fixed day a calendar passes (they read 'soon' from
// 2026-12-19 and 'overdue' after the 20th, #3652).
const dueLater=new Date(Date.now()+365*86400000).toISOString();
const plan={id:'70000000-0000-4000-8000-000000000001',name:'Content plan',madeAt:'2026-12-05T00:00:00.000Z'};
const open={id:'70000000-0000-4000-8000-000000000003',name:'Open plan',madeAt:'2026-12-05T00:00:00.000Z',visibility:'public'};
const boards=[{company,...plan},{company:otherCompany,id:'70000000-0000-4000-8000-000000000002',name:'Alder plan',madeAt:'2026-12-05T00:00:00.000Z'},{company,...open}];
const shown=({company:_,...board})=>board;
/** The board each card is on. */
const openCard='71000000-0000-4000-8000-000000000003', planCard='71000000-0000-4000-8000-000000000001';
const cards={[openCard]:open.id,[planCard]:plan.id};
// Each is read by every Member of its Company, a Company Administrator its Admin; a visitor reads the public one alone
// (#1370: db.mjs works out who reads which).
// Who watches each board's changes (db.mjs `watch`), which the tests hand changes to as the store does after a commit.
const watching=new Map(), groundsSet=new Map();
const store={
 watch:(board,watcher)=>{ watching.set(board,watcher); return ()=>watching.delete(board); },
 boards:async by=>boards.filter(board=>board.company===by.company).map(shown),
 // A person's own cards (#1395): the page reads them from the API; here it is only drawn.
 myCards:async()=>({boards:[],cards:[]}),
 board:async(by,id)=>{
  const found=boards.find(board=>board.company===by.company&&board.id===id);
  const visibility=found?.visibility??'company';
  return found?{...shown(found),visibility,role:by.role==='owner'?'admin':null,member:false,reads:by.role!=='visitor'||visibility==='public'}:null;
 },
 // A Plan card's board, for the card's own address (#1372): a card on the public board and one on the Company's.
 cardBoard:async(by,card)=>{ const on=cards[card.toLowerCase()]; return on?store.board(by,on):null; },
 // A Plan card as the embed view reads it (#1789): its front, its description and who is on it.
 card:async(by,id)=>{
  const read=await store.cardBoard(by,id);
  if(!read?.reads) throw new Refused(404,'notFound');
  return {id:id.toLowerCase(),name:'A <b>card</b>',start:null,due:dueLater,complete:false,
   description:'A **bold** line\n\n- one\n- <script>alert(1)</script>',labels:[{name:'Video',colour:'sky_bold'},{name:'',colour:'green'}],
   members:[{id:person,name:'Reviewer Two'}],board:{id:read.id,name:read.name}};
 },
 // The board's newest change, which a board's socket says in its hello once it watches it (#3081).
 lastChange:async()=>6,
 contents:async(by,id)=>{ const read=await store.board(by,id); if(!read?.reads) throw new Refused(404,'notFound'); return {id,name:read.name,lists:[],archivedLists:[]}; },
 make:async(by,name)=>{ const made={company:by.company,id:randomUUID(),name,madeAt:new Date().toISOString()}; boards.push(made); return shown(made); },
 setBackground:async(by,id,asked)=>{ groundsSet.set(id,asked); return {id,background:asked}; },
};
let addon;
before(async()=>{
 addon=planBoardServer({key,store});
 await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve));
 port=addon.address().port;
});
after(()=>{ addon?.closeAllConnections(); addon?.close(); });

const gate=(over={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'viewer',
 'x-forwarded-prefix':'/c/pq-learning/plan/addon',...over});
const ask=(path,headers={})=>fetch(`http://127.0.0.1:${port}${path}`,{headers});
/** The status an upgrade to the Add-on's socket is answered with, and its first frame's text when it opened. */
function upgrade(headers,path='/live') {
 return new Promise((resolve,reject)=>{
  const offered=randomBytes(16).toString('base64');
  const asked=request({host:'127.0.0.1',port,path,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':offered,...headers}});
  asked.on('upgrade',(answer,socket,early)=>{
   // RFC 6455's accept for the key offered, as a browser checks it before it opens the socket.
   assert.equal(answer.headers['sec-websocket-accept'],createHash('sha1').update(`${offered}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64'));
   // The first frame (an unmasked text frame under 126 bytes) may come with the upgrade answer itself, in `early`, or
   // after it, whole or in parts.
   let got=early;
   const whole=()=>{
    if(got.length<2||got.length<2+(got[1]&0x7f)) return;
    socket.destroy();
    resolve({status:101,said:got.subarray(2,2+(got[1]&0x7f)).toString('utf8')});
   };
   socket.on('data',data=>{ got=Buffer.concat([got,data]); whole(); });
   whole();
  });
  asked.on('response',answer=>{ answer.resume(); resolve({status:answer.statusCode}); });
  asked.on('error',reject);
  asked.end();
 });
}

test('through the gate the Add-on serves its page in English and dark, its API answers who the gate said they are, and its socket opens',async()=>{
 const home=await ask('/',gate());
 assert.equal(home.status,200);
 const html=await home.text();
 assert.match(html,/<html lang="en" style="color-scheme:dark"/);
 assert.doesNotMatch(html,/<html[^>]* (?:dir|data-theme)=/);
 assert.match(html,/<base href="\/c\/pq-learning\/plan\/addon\/">/);
 assert.match(html,/Plan boards/);
 const owners=await (await ask(`/b/${plan.id}`,gate({'x-gtmworks-role':'owner'}))).text();
 // A Company Administrator is Admin of every board (#1370).
 assert.match(owners,/Your role on this board: Admin/);
 assert.match(owners,/data-can-change="true"/);
 // Every board's page says the person's role on it: no board is anyone's Drawer (#3420).
 const sharedPage=await (await ask(`/b/${plan.id}`,gate({'x-gtmworks-role':'contributor'}))).text();
 assert.match(sharedPage,/<p class="role" id="your-role">[^<]+<\/p>/);
 assert.doesNotMatch(sharedPage,/data-drawer/);
 const me=await ask('/api/me',gate({'x-gtmworks-role':'contributor'}));
 assert.deepEqual({...await me.json(),version:undefined},{person,company,role:'contributor',version:undefined});
 // It says the Add-on's version, which a page drawn by another reloads for (#3074).
 assert.deepEqual(await upgrade(gate()),{status:101,said:JSON.stringify({kind:'hello',role:'viewer',version})});
});

test('a request that skips the gate gets the missing page, on a page, an API route and a socket',async()=>{
 const skips={
  'no key':{...gate(),'x-gtmworks-gate':undefined},
  'another key':gate({'x-gtmworks-gate':randomBytes(32).toString('hex')}),
  'no person':{...gate(),'x-gtmworks-person':undefined},
  'a Role that is none':gate({'x-gtmworks-role':'admin'}),
  'an address outside a Company':gate({'x-forwarded-prefix':'/elsewhere'}),
 };
 for(const [how,raw] of Object.entries(skips)) {
  const headers=Object.fromEntries(Object.entries(raw).filter(([,value])=>value!==undefined));
  for(const path of ['/',`/b/${plan.id}`,'/api/me','/api/boards',`/api/boards/${plan.id}`,'/app.js']) {
   const answer=await ask(path,headers);
   assert.equal(answer.status,404,`${how}: ${path}`);
   assert.equal(await answer.text(),'Not found');
  }
  assert.deepEqual(await upgrade(headers),{status:404},`${how}: the socket`);
 }
});

// #3429: the Add-on says the contract it was built with, the hash of contract.mjs, to the gate's key alone, so the gate
// can tell an Add-on an update left running from the one its files pin.
test('the Add-on says the contract it was built with to the gate\'s key, and the missing page to anything else (#3429)',async()=>{
 const said=await ask(contractPath,{'x-gtmworks-gate':key});
 assert.equal(said.status,200);
 assert.equal(await said.text(),contractHash);
 assert.equal(contractHash,createHash('sha256').update(readFileSync('addons/plan-board/contract.mjs')).digest('hex'));
 for(const headers of [{},{'x-gtmworks-gate':randomBytes(32).toString('hex')}]) {
  const refused=await ask(contractPath,headers);
  assert.equal(refused.status,404);
  assert.equal(await refused.text(),'Not found');
 }
});

/** The text frames the Add-on sends (unmasked, each under 64 KiB), from the bytes read so far. @param {Buffer} bytes */
function textFrames(bytes) {
 const said=[];
 for(let at=0;at+2<=bytes.length;) {
  let length=bytes[at+1]&0x7f, head=2;
  if(length===126) { if(at+4>bytes.length) break; length=bytes.readUInt16BE(at+2); head=4; }
  if(at+head+length>bytes.length) break;
  if((bytes[at]&0x0f)===1) said.push(JSON.parse(bytes.subarray(at+head,at+head+length).toString('utf8')));
  at+=head+length;
 }
 return said;
}

test('a board\'s socket opens for a board of the person\'s Company alone, says hello with its beat, then sends each change its store hands it, in order, telling its own page\'s apart, and closes when told a change may have been missed (#1369)',{timeout:10000},async()=>{
 const other=boards[1].id;
 for(const path of [`/live?board=${other}`,'/live?board=not-a-board','/live?board=70000000-0000-4000-8000-00000000dead']) assert.deepEqual(await upgrade(gate(),path),{status:404},path);
 assert.equal(watching.size,0,'nothing is watched for a socket refused');
 const said=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:`/live?board=${plan.id}&page=${'ab'.repeat(16)}`,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early, handed=false, lostTold=false;
   const read=()=>{
    const frames=textFrames(got);
    // Once it said hello, the board is watched: three changes, handed once, the second with the neighbours the store
    // spread out.
    if(frames.length>=1&&!handed) {
     handed=true;
     const entry=(id,kind)=>({id,kind,at:'2026-12-05T00:00:00.000Z',list:'l',card:'c',before:null,after:{name:'One'},person:{id:person,name:'Vera'},board:plan.id});
     watching.get(plan.id).change({entry:entry(7,'card.created'),page:null});
     watching.get(plan.id).change({entry:entry(8,'card.moved'),page:'ab'.repeat(16),spreadOut:[{id:'c',position:1}]});
     watching.get(plan.id).change({entry:entry(9,'card.renamed'),page:'cd'.repeat(16)});
    }
    // A change the store may have missed (a commit whose answer was lost) closes the socket, so its page reads again.
    if(frames.length===4&&!lostTold) { lostTold=true; socket.once('close',()=>resolve(frames)); watching.get(plan.id).lost(); }
   };
   socket.on('data',data=>{ got=Buffer.concat([got,data]); read(); });
   read();
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 assert.deepEqual(said.map(({kind,id,own,spreadOut})=>({kind,id,own,spreadOut})),[
  {kind:'hello',id:undefined,own:undefined,spreadOut:undefined},
  {kind:'change',id:7,own:false,spreadOut:undefined},
  {kind:'change',id:8,own:true,spreadOut:[{id:'c',position:1}]},
  {kind:'change',id:9,own:false,spreadOut:undefined},
 ]);
 // It says the board's newest change once it watched it: every later one comes on it, so a page that read the board beside
 // it up to that change misses none (#3081).
 assert.deepEqual(said[0],{kind:'hello',role:'viewer',boardRole:null,beat:15000,version,lastChange:6});
 assert.equal(said[1].entry.kind,'card.created');
 // No page is told another page's name.
 assert.ok(said.every(message=>!('page' in message)));
 // Closed, it watches the board no more.
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(watching.size,0);
});

/** Whether the Add-on sent a close frame among the bytes read. @param {Buffer} bytes */
function closeSent(bytes) {
 for(let at=0;at+2<=bytes.length;) {
  let length=bytes[at+1]&0x7f, head=2;
  if(length===126) { if(at+4>bytes.length) break; length=bytes.readUInt16BE(at+2); head=4; }
  if((bytes[at]&0x0f)===8) return true;
  at+=head+length;
 }
 return false;
}

/** The text frames a board's socket sends until it closes, the store handed `changes` once it said hello. */
function watched(headers,board,changes) {
 return new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:`/live?board=${board}`,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...headers}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early, handed=false;
   const read=()=>{ if(!handed&&textFrames(got).length>=1) { handed=true; for(const change of changes) watching.get(board)?.change(change); } };
   socket.on('data',data=>{ got=Buffer.concat([got,data]); read(); });
   // `closed`: the Add-on itself sent a close frame, rather than the socket ending here after a second.
   socket.on('close',()=>resolve(Object.assign(textFrames(got),{closed:closeSent(got)})));
   setTimeout(()=>socket.end(),1000);
   read();
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
}

test('a board\'s socket opens for a person who reads the board alone, sends a board\'s links and requests to its Admins alone, and closes once a change may narrow who reads it (#1370)',{timeout:10000},async()=>{
 const entry=(id,kind)=>({entry:{id,kind,at:'2026-12-05T00:00:00.000Z',list:null,card:null,before:null,after:null,person:{id:person,name:'Vera'},board:plan.id},page:null});
 // A visitor, who reads a public board's page, gets no socket, not even the public board's.
 assert.deepEqual(await upgrade(gate({'x-gtmworks-role':'visitor','x-gtmworks-person':''}),`/live?board=${open.id}`),{status:404});
 assert.equal(watching.size,0);
 const kinds=frames=>frames.map(frame=>frame.entry?.kind??frame.kind);
 // A Viewer (no board role) is not told of a link made or a request to join; a Company Administrator, Admin, is.
 const changes=[entry(1,'link.made'),entry(2,'join.asked'),entry(3,'card.created')];
 const viewer=await watched(gate(),plan.id,changes);
 assert.deepEqual(kinds(viewer),['hello','card.created']);
 const owner=await watched(gate({'x-gtmworks-role':'owner'}),plan.id,changes);
 assert.deepEqual(kinds(owner),['hello','link.made','join.asked','card.created']);
 assert.equal(owner[0].boardRole,'admin');
 // A change that may narrow who reads the board is sent, then the socket closes, so the page asks again what it may read.
 for(const kind of ['board.visibility','member.role','member.removed','member.left']) {
  assert.deepEqual(kinds(await watched(gate(),plan.id,[entry(4,kind),entry(5,'card.created')])),['hello',kind],kind);
 }
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(watching.size,0);
});

test('a board\'s socket watches before it reads the board: a demotion committed while it reads closes it after its hello, before it sends an Admin\'s change under the old role; one committed otherwise is sent as it comes (#1770)',{timeout:10000},async()=>{
 const entry=(id,kind)=>({entry:{id,kind,at:'2026-12-07T00:00:00.000Z',list:null,card:null,before:null,after:null,person:{id:person,name:'Admin'},board:plan.id},page:null});
 const kinds=frames=>frames.map(frame=>frame.entry?.kind??frame.kind);
 const read=store.board;
 // The store hands the board's watchers `during` while the socket's board read is in flight: committed after the read
 // took the person's role (Admin) and before it answered.
 const readWhile=during=>{ store.board=async(by,id)=>{ const board=await read(by,id); assert.ok(watching.has(id),'the board is watched while it is read'); for(const change of during) watching.get(id).change(change); return board; }; };
 try {
  for(const kind of ['member.role','member.removed']) {
   readWhile([entry(1,kind)]);
   const frames=await watched(gate({'x-gtmworks-role':'owner'}),plan.id,[entry(2,'link.made'),entry(3,'join.asked')]);
   assert.deepEqual(kinds(frames),['hello'],kind);
   assert.equal(frames.closed,true,`${kind}: the Add-on closes the socket, so the page opens another`);
  }
  // A change in that window that narrows nothing is sent after the hello, filtered by the role read, then every later one.
  readWhile([entry(4,'link.made'),entry(5,'card.created')]);
  const viewer=await watched(gate(),plan.id,[entry(6,'card.renamed')]);
  assert.deepEqual(kinds(viewer),['hello','card.created','card.renamed']);
  assert.equal(viewer.closed,false,'nothing narrowed: the socket stays open');
  readWhile([entry(4,'link.made'),entry(5,'card.created')]);
  assert.deepEqual(kinds(await watched(gate({'x-gtmworks-role':'owner'}),plan.id,[entry(6,'join.asked')])),['hello','link.made','card.created','join.asked']);
 } finally { store.board=read; }
 await new Promise(resolve=>setTimeout(resolve,100));
 assert.equal(watching.size,0);
 // A page that goes while its board is still read is watched no more from then, not once the read ends.
 let answer=()=>{};
 store.board=async(by,id)=>{ await new Promise(resolve=>{ answer=resolve; }); return read(by,id); };
 try {
  const asked=request({host:'127.0.0.1',port,path:`/live?board=${plan.id}`,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('error',()=>{});
  asked.end();
  await until(()=>watching.has(plan.id),'the board to be watched while it is read');
  asked.destroy();
  await until(()=>watching.size===0,'the board to be unwatched once the page went, its read still waiting');
 } finally { answer(); store.board=read; }
});

test('a Viewer\'s write to the board or a Plan card is refused before the board is asked, and a board\'s page carries the board its script draws (#1368, #1372, #1373, #1374, #1376, #1379)',async()=>{
 const write=(method,path)=>fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{...gate(),'content-type':'application/json'},body:JSON.stringify({name:'Ideas'})});
 for(const [method,path] of [['POST','/api/boards'],['POST',`/api/boards/${plan.id}/lists`],['PATCH',`/api/lists/${plan.id}`],['POST',`/api/lists/${plan.id}/cards`],['PATCH',`/api/cards/${plan.id}`],
  // The open card's writes (#1372).
  ['POST',`/api/cards/${plan.id}/members`],['DELETE',`/api/cards/${plan.id}/members/${person}`],['POST',`/api/cards/${plan.id}/labels`],
  ['DELETE',`/api/cards/${plan.id}/labels/${plan.id}`],['POST',`/api/boards/${plan.id}/labels`],['PATCH',`/api/labels/${plan.id}`],['DELETE',`/api/labels/${plan.id}`],
  // The list menu's acts (#1380), and an image put in a card's description (#1373).
  ...['copy','move-cards','sort','archive-cards'].map(act=>['POST',`/api/lists/${plan.id}/${act}`]),['POST',`/api/cards/${plan.id}/files`],
  // The open card's actions (#1379).
  ...['copy','mirror','merge'].map(act=>['POST',`/api/cards/${plan.id}/${act}`]),['PUT',`/api/cards/${plan.id}/vote`],['DELETE',`/api/cards/${plan.id}/vote`],['DELETE',`/api/cards/${plan.id}`],
  // A card's checklists and their items (#1374).
  ['POST',`/api/cards/${plan.id}/checklists`],['PATCH',`/api/checklists/${plan.id}`],['DELETE',`/api/checklists/${plan.id}`],['POST',`/api/checklists/${plan.id}/items`],
  ['PATCH',`/api/items/${plan.id}`],['DELETE',`/api/items/${plan.id}`],['POST',`/api/items/${plan.id}/card`],
  // Comments (#1376): watching is the Viewer's own, and is not refused here.
  ['POST',`/api/cards/${plan.id}/comments`],['PATCH',`/api/comments/${plan.id}`],['DELETE',`/api/comments/${plan.id}`],['PUT',`/api/comments/${plan.id}/reactions`]]) {
  const refused=await write(method,path);
  assert.deepEqual([refused.status,await refused.json()],[403,{error:'readOnly'}],`${method} ${path} as a Viewer`);
 }
 const page=await (await ask(`/b/${plan.id}`,gate())).text();
 assert.match(page,new RegExp(`data-board="${plan.id}"`));
 assert.match(page,/<script type="application\/json" id="words">/);
 // The script that reads a card's description, bundled first into the page's one script (#1373, #3452), and no split screen's (#3420).
 // Each under the name of this release's files, which a browser keeps (#1887); the page's modules are one bundled script (#3452).
 assert.ok(page.includes(`<script type="module" src="${assetsPath}/built/start.js"></script>`));
 // The Markdown reader first, the board's own start before the page's shared script, then the notification socket, search
 // and menus and the mark that the page is wired last, in the order the page read them as separate scripts; a visitor has
 // no socket, search or menus.
 assert.deepEqual(modulesRun('start',false),['/markdown.js','/page/start.js','/app.js','/page/notes-live.js','/page/search.js','/page/menus.js','/page/wired.js']);
 assert.deepEqual(modulesRun('start',true),['/markdown.js','/page/start.js','/app.js','/page/wired.js']);
 assert.doesNotMatch(page,/id="layout"|split\.js/);
 const reader=await ask('/markdown.js',gate());
 assert.equal(reader.status,200);
 assert.match(await reader.text(),/globalThis\.planBoardMarkdown/);
});

test('a socket that sends a frame larger than the Add-on keeps is closed as too big, and the Add-on still answers',{timeout:10000},async()=>{
 const closed=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early;
   socket.on('data',data=>{ got=Buffer.concat([got,data]); });
   socket.on('close',()=>resolve(got));
   // A masked text frame that says its payload is 1 GiB, and its first bytes.
   const head=Buffer.alloc(14); head[0]=0x81; head[1]=0x80|127; head.writeBigUInt64BE(1n<<30n,2); randomBytes(4).copy(head,10);
   socket.write(Buffer.concat([head,randomBytes(1024)]));
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 // The hello frame, then a close frame whose code is 1009 (message too big).
 const hello=2+(closed[1]&0x7f);
 assert.deepEqual([...closed.subarray(hello,hello+4)],[0x88,2,0x03,0xf1]);
 assert.equal((await ask('/api/me',gate())).status,200);
});

test('a ping whose head comes split over several reads is answered with a pong, and a close is answered with a close',{timeout:10000},async()=>{
 const said=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket,early)=>{
   let got=early;
   socket.on('data',data=>{ got=Buffer.concat([got,data]); });
   socket.on('close',()=>resolve(got));
   const mask=randomBytes(4), payload=Buffer.from('are you there');
   const masked=Buffer.from(payload.map((byte,index)=>byte^mask[index%4]));
   const ping=Buffer.concat([Buffer.from([0x89,0x80|payload.length]),mask,masked]);
   // The ping in three writes, one byte of its head first; then a masked close with code 1000.
   socket.write(ping.subarray(0,1));
   setImmediate(()=>{ socket.write(ping.subarray(1,4)); setImmediate(()=>{
    socket.write(ping.subarray(4));
    const code=Buffer.from([0x03,0xe8]), closeMask=randomBytes(4);
    socket.write(Buffer.concat([Buffer.from([0x88,0x82]),closeMask,Buffer.from(code.map((byte,index)=>byte^closeMask[index%4]))]));
   }); });
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 const hello=2+(said[1]&0x7f);
 const pong=said.subarray(hello);
 assert.deepEqual([pong[0],pong[1]],[0x8a,13]);
 assert.equal(pong.subarray(2,15).toString('utf8'),'are you there');
 assert.deepEqual([...pong.subarray(15,19)],[0x88,2,0x03,0xe8]);
});

/** A masked frame as a browser sends it. @param {number} opcode @param {Buffer} payload */
function browserFrame(opcode,payload) {
 const length=payload.length, mask=randomBytes(4);
 const head=length<126?Buffer.from([0x80|opcode,0x80|length]):length<65536?Buffer.from([0x80|opcode,0x80|126,length>>8,length&255]):(()=>{ const big=Buffer.alloc(10); big[0]=0x80|opcode; big[1]=0x80|127; big.writeBigUInt64BE(BigInt(length),2); return big; })();
 return Buffer.concat([head,mask,Buffer.from(payload.map((byte,index)=>byte^mask[index%4]))]);
}

test('the Add-on reads a frame of the largest size it keeps whose last bytes come in one read with a ping, and keeps no more than one such frame between reads',()=>{
 const largest=64*1024;
 const big=browserFrame(2,randomBytes(largest)), ping=browserFrame(9,Buffer.from('ok'));
 const reader=frameReader(largest);
 // All but the frame's last 14 bytes, in reads of 1000 bytes; nothing is whole yet, and no more than the frame is kept.
 for(let at=0;at<big.length-14;at+=1000) {
  const {frames,tooBig}=reader.read(big.subarray(at,Math.min(at+1000,big.length-14)));
  assert.deepEqual([frames.length,tooBig],[0,false]);
  assert.ok(reader.kept()<=largest+14,`${reader.kept()} bytes kept`);
 }
 const last=reader.read(Buffer.concat([big.subarray(big.length-14),ping]));
 assert.equal(last.tooBig,false);
 assert.deepEqual(last.frames.map(({opcode,payload})=>[opcode,payload.length]),[[2,largest],[9,2]]);
 assert.equal(last.frames[1].payload.toString('utf8'),'ok');
 assert.equal(reader.kept(),0);
});

test('the Add-on reads a frame whose head comes one byte at a time, and refuses a frame larger than it keeps as soon as its length is read',()=>{
 const reader=frameReader(64*1024);
 const ping=browserFrame(9,Buffer.from('are you there'));
 const read=[...ping].flatMap(byte=>reader.read(Buffer.from([byte])).frames);
 assert.deepEqual(read.map(({opcode,payload})=>[opcode,payload.toString('utf8')]),[[9,'are you there']]);
 // A head that says 1 GiB: refused with its first ten bytes, before any of the payload is kept.
 const huge=Buffer.alloc(10); huge[0]=0x82; huge[1]=0x80|127; huge.writeBigUInt64BE(1n<<30n,2);
 assert.deepEqual(reader.read(huge.subarray(0,9)),{frames:[],tooBig:false});
 assert.deepEqual(reader.read(huge.subarray(9)),{frames:[],tooBig:true});
 assert.equal(reader.kept(),0);
 assert.deepEqual(reader.read(randomBytes(100)),{frames:[],tooBig:true},'nothing is read after');
 // One byte over the largest is refused too; the largest itself is not.
 assert.equal(frameReader(64*1024).read(browserFrame(2,Buffer.alloc(64*1024+1))).tooBig,true);
 assert.equal(frameReader(64*1024).read(browserFrame(2,Buffer.alloc(64*1024))).tooBig,false);
});

test('when gtmworks\'s side of a socket ends, the Add-on closes its own',{timeout:10000},async()=>{
 await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate()}});
  asked.on('upgrade',(_answer,socket)=>{ socket.resume(); socket.on('end',resolve); socket.end(); });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
});

test('the Add-on refuses to start without the install\'s gate key, or with one that is not one, and without its database',async()=>{
 const database='postgresql://plan_board:x@127.0.0.1:1/postgres';
 const {host,port:childPort}=ownAddress();
 for(const [given,url] of [['',database],['short',database],['g'.repeat(64),database],[key,''],[key,'http://elsewhere']]) {
  const started=spawn(process.execPath,['addons/plan-board/server.mjs'],{env:{...process.env,PLAN_BOARD_KEY:given,PLAN_BOARD_DATABASE_URL:url,PORT:String(childPort),HOST:host},stdio:'ignore'});
  assert.notEqual(await new Promise(resolve=>started.once('exit',resolve)),0,JSON.stringify([given,url]));
 }
});

const form=(headers,name,fields={})=>fetch(`http://127.0.0.1:${port}/boards`,{method:'POST',redirect:'manual',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name,...fields}).toString()});

test('a Member sees their Company\'s boards and no other Company\'s, and a Member who may write makes one by its name (#1367)',async()=>{
 const home=await (await ask('/',gate())).text();
 assert.match(home,/Open Content plan/);
 assert.doesNotMatch(home,/Alder plan/);
 assert.doesNotMatch(home,/<form class="make"/,'a Viewer makes no board');
 assert.equal((await form(gate(),'Mine')).status,404,'and is refused one');
 assert.equal((await ask('/b/70000000-0000-4000-8000-000000000002',gate())).status,404,'another Company\'s board is the missing page');
 assert.equal((await ask('/b/not-a-board',gate())).status,404);
 const writer=gate({'x-gtmworks-role':'contributor'});
 assert.match(await (await ask('/',writer)).text(),/<form class="pop-body make" method="post" action="boards">/);
 const made=await form(writer,'  Launch   week ');
 assert.equal(made.status,303);
 const at=made.headers.get('location');
 assert.match(at,/^\/c\/pq-learning\/plan\/addon\/b\/[0-9a-f-]{36}$/);
 const page=await (await ask(at.replace('/c/pq-learning/plan/addon',''),writer)).text();
 assert.match(page,/<h1 id="board-name"><bdi>Launch week<\/bdi><\/h1>/);
 assert.deepEqual((await (await ask('/api/boards',writer)).json()).map(board=>board.name),['Content plan','Open plan','Launch week']);
 // A background picked in its Create board popover is painted on the board just made (#2360), and one not a colour is left out.
 const painted=await form(writer,'  Painted   board ',{background:'ocean'});
 assert.equal(painted.status,303);
 assert.deepEqual(groundsSet.get(painted.headers.get('location').split('/').at(-1)),{colour:'ocean'});
 const unpainted=await form(writer,'Plain board',{background:'not-a-colour'});
 assert.equal(unpainted.status,303);
 assert.equal(groundsSet.has(unpainted.headers.get('location').split('/').at(-1)),false);
 const empty=await form(writer,'   ');
 assert.equal(empty.status,400);
 assert.match(await empty.text(),/Give the board a name\./);
 // Who sees it is one of the three the form offers: any other, only a changed request's, is said with a 400, from a
 // template or not, never a 503 (#3074).
 for(const fields of [{visibility:'everyone'},{visibility:'everyone',template:'campaign-plan'},{visibility:'everyone',template:'70000000-0000-4000-8000-000000000009'}]) {
  const unseen=await form(writer,'Seen by whom',fields);
  assert.equal(unseen.status,400,JSON.stringify(fields));
  assert.match(await unseen.text(),/Choose who sees the board\./);
 }
 assert.equal(boardName('x'.repeat(201)),null);
 assert.equal(boardName('<b>'),'<b>');
});


/** The text of the Add-on's code at these paths, a folder's every file (#1701: the page is a module per area). @param {string[]} paths */
const addonCode=paths=>paths.flatMap(path=>path.endsWith('js')?[readFileSync(path,'utf8')]:readdirSync(path).sort().map(name=>readFileSync(`${path}/${name}`,'utf8')));

test('each of the Add-on\'s strings is in its catalogue, and its look is gtmworks\'s values from DESIGN.md',()=>{
 const {en}=catalogues;
 // Every string its server and its page script name is in them (#1368).
 const named=addonCode(['addons/plan-board/app.mjs','addons/plan-board/pages.mjs','addons/plan-board/public/app.js','addons/plan-board/public/page'])
  .flatMap(code=>[...code.matchAll(/\bt\('([A-Za-z]+)'/g)].map(match=>match[1]));
 assert.ok(named.length>30,`${named.length} strings named`);
 for(const name of named) assert.ok(name in en,`${name} is in the catalogues`);
 for(const [name,said] of Object.entries(en)) assert.notEqual(said.trim(),'',name);
 assert.equal(readFileSync(tokensFile,'utf8'),planBoardTokens(),'node scripts/plan-board-tokens.mjs write');
 assert.equal(readFileSync(labelsFile,'utf8'),planBoardLabels(),'node scripts/plan-board-tokens.mjs write');
});

test('a Plan board label\'s thirty colours each carry their name at AA contrast, 4.5:1 or more (#1372)',async()=>{
 const { colours } = await import('../addons/plan-board/labels.mjs');
 assert.equal(colours.length,30);
 const light=/** @param {string} hex */hex=>{ const [r,g,b]=[1,3,5].map(at=>parseInt(hex.slice(at,at+2),16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4); return 0.2126*r+0.7152*g+0.0722*b; };
 /** The one hex of a colour: the Plan board is dark only (ADR 0070). @param {string} value */
 const hexOf=value=>{ const found=[...value.matchAll(/#[0-9a-f]{6}\b/gi)].map(match=>match[0]); assert.equal(found.length,1,value); return found[0]; };
 const ratio=(/** @type {string} */ a,/** @type {string} */ b)=>{ const [x,y]=[light(a),light(b)]; return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
 for(const colour of colours) {
  const value=hexOf(colour.value), ink=hexOf(colour.ink);
  assert.ok(ratio(value,ink)>=4.5,`${colour.name}: ${ink} on ${value} is ${ratio(value,ink).toFixed(2)}:1`);
 }
});

test('a repeating Plan card\'s next due date is the same time of day in the zone it was set in, a day, a week, a month or a year on (#1372)',async()=>{
 const { nextDue, repeats, reminders } = await import('../addons/plan-board/dates.mjs');
 assert.deepEqual([...repeats],['daily','weekly','monthly','yearly']);
 assert.deepEqual([...reminders],[0,5,10,15,60,120,1440,2880]);
 const cairo='Africa/Cairo';
 // 9:00 in Cairo on Thursday 3 December 2026 (winter: UTC+2).
 const due=new Date('2026-12-03T07:00:00Z');
 assert.equal(nextDue(due,'daily',cairo).toISOString(),'2026-12-04T07:00:00.000Z');
 assert.equal(nextDue(due,'weekly',cairo).toISOString(),'2026-12-10T07:00:00.000Z');
 assert.equal(nextDue(due,'monthly',cairo).toISOString(),'2027-01-03T07:00:00.000Z');
 assert.equal(nextDue(due,'yearly',cairo).toISOString(),'2027-12-03T07:00:00.000Z');
 // Across Cairo's move to summer time (the last Friday of April 2027), 9:00 stays 9:00: UTC+3 from then.
 assert.equal(nextDue(new Date('2027-04-29T07:00:00Z'),'daily',cairo).toISOString(),'2027-04-30T06:00:00.000Z');
 // A month without the day ends on its last day; a year without 29 February on the 28th.
 assert.equal(nextDue(new Date('2027-01-31T07:00:00Z'),'monthly',cairo).toISOString(),'2027-02-28T07:00:00.000Z');
 assert.equal(nextDue(new Date('2028-02-29T07:00:00Z'),'yearly',cairo).toISOString(),'2029-02-28T07:00:00.000Z');
 // A time the clocks skip that day (02:30 when New York moves to summer time) is the first time after the gap, 03:30;
 // a time they read twice (01:30 when they go back) is the first of the two.
 assert.equal(nextDue(new Date('2027-03-13T07:30:00Z'),'daily','America/New_York').toISOString(),'2027-03-14T07:30:00.000Z');
 assert.equal(nextDue(new Date('2027-11-06T05:30:00Z'),'daily','America/New_York').toISOString(),'2027-11-07T05:30:00.000Z');
 // East of UTC too: 02:30 in Auckland the morning its clocks go back from 03:00 is the first 02:30, at +13.
 assert.equal(nextDue(new Date('2027-04-02T13:30:00Z'),'daily','Pacific/Auckland').toISOString(),'2027-04-03T13:30:00.000Z');
 // Without a zone, the clock is UTC's.
 assert.equal(nextDue(new Date('2026-12-03T23:30:00Z'),'daily').toISOString(),'2026-12-04T23:30:00.000Z');
});

test('a visitor, passed by the gate with no person, reads a public board\'s page and nothing else (#1370)',async()=>{
 const visitor=gate({'x-gtmworks-person':'','x-gtmworks-role':'visitor'});
 const page=await ask(`/b/${open.id}`,visitor);
 assert.equal(page.status,200);
 const html=await page.text();
 assert.match(html,/<h1 id="board-name"><bdi>Open plan<\/bdi><\/h1>/);
 assert.match(html,/data-can-change="false"/);
 assert.match(html,/data-visitor="true"/);
 assert.match(html,/Public board: you can see it but not change it\./);
 assert.doesNotMatch(html,/<a class="back"/,'a visitor is offered no way to the Company\'s boards');
 // Any board that is not public is the missing page to a visitor, as is anything that does not exist.
 for(const path of [`/b/${plan.id}`,`/api/boards/${plan.id}`,'/b/70000000-0000-4000-8000-000000000009']) {
  const closed=await ask(path,visitor);
  assert.equal(closed.status,404,path);
  assert.equal(await closed.text(),'Not found',`${path}: the gate's own missing page, nothing of the board`);
 }
 assert.equal((await (await ask(`/api/boards/${open.id}`,visitor)).json()).name,'Open plan');
 // A HEAD is answered as its GET, with no body: the public board's read is there, the other board's is not.
 for(const [board,status] of [[open.id,200],[plan.id,404]]) {
  const head=await fetch(`http://127.0.0.1:${port}/api/boards/${board}`,{method:'HEAD',headers:visitor});
  assert.equal(head.status,status,`HEAD ${board}`);
  assert.equal(await head.text(),'');
 }
 for(const path of ['/','/api/me','/api/boards',`/api/boards/${plan.id}/members`,`/api/boards/${plan.id}/activity`,'/join/'+'a'.repeat(43)]) {
  assert.equal((await ask(path,visitor)).status,404,path);
 }
 for(const [method,path] of [['POST','/boards'],['POST',`/api/boards/${open.id}/requests`],['PATCH',`/api/boards/${open.id}`],['POST',`/b/${open.id}/ask`]]) {
  assert.equal((await fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{...visitor,'content-type':'application/json'},body:'{}'})).status,404,`${method} ${path}`);
 }
 assert.deepEqual(await upgrade(visitor),{status:404},'a visitor has no socket');
 // A visitor's standing never carries a person, and a person's never lacks one.
 assert.equal((await ask(`/b/${open.id}`,gate({'x-gtmworks-role':'visitor'}))).status,404);
 assert.equal((await ask(`/b/${open.id}`,gate({'x-gtmworks-person':''}))).status,404);
});

test('a board or a card that is not there opens a page that says so and leads back; a script and a visitor get the bare answer (#4137)',async()=>{
 const opens={accept:'text/html,application/xhtml+xml'}, visitor=gate({'x-gtmworks-role':'visitor','x-gtmworks-person':''});
 for(const path of ['/b/70000000-0000-4000-8000-00000000dead','/c/70000000-0000-4000-8000-00000000dead','/nothing']) {
  const opened=await ask(path,{...gate(),...opens});
  assert.equal(opened.status,404,path);
  assert.match(opened.headers.get('content-type')??'',/text\/html/,path);
  const said=await opened.text();
  assert.ok(/<h1>Page not found<\/h1>/.test(said),`${path}: says it is not there`);
  assert.match(said,/<a class="button" href="\.\/">/,`${path}: leads back to the boards`);
  assert.equal(await (await ask(path,gate())).text(),'Not found',`${path}: a script's ask`);
  assert.equal(await (await ask(path,{...visitor,...opens})).text(),'Not found',`${path}: a visitor`);
 }
 // The pages of a Company Administrator alone say the same to anyone else.
 for(const path of ['/guests','/import','/abuse-reports']) {
  const closed=await ask(path,{...gate({'x-gtmworks-role':'contributor'}),...opens});
  assert.equal(closed.status,404,path);
  assert.match(await closed.text(),/<h1>Page not found<\/h1>/,path);
 }
});

test('a Plan card\'s QR code is a QR code of its link: level M, its finder patterns in three corners, the same format in both its copies, and the symbol a decoder read (#1379)',()=>{
 const link='https://gtm.example.com/c/pq-learning/plan/c/0b6f1f1e-6a77-4c55-9a52-2d1b7e8a9c10';
 const modules=qrModules(link);
 // 75 bytes take version 5 at level M: 37 modules a side.
 assert.equal(modules.length,37);
 assert.ok(modules.every(row=>row.length===37));
 const size=modules.length;
 for(const [x,y] of [[0,0],[size-7,0],[0,size-7]]) {
  for(let dy=0;dy<7;dy++) for(let dx=0;dx<7;dx++) {
   const far=Math.max(Math.abs(dx-3),Math.abs(dy-3));
   assert.equal(modules[y+dy][x+dx],far!==2,`finder at ${x},${y}`);
  }
 }
 // The format, read from both its copies, is the same, says level M (00), and its BCH code checks.
 const bit=(x,y)=>modules[y][x]?1:0;
 const first=[...[0,1,2,3,4,5,7,8].map(y=>bit(8,y)),bit(7,8),...[5,4,3,2,1,0].map(x=>bit(x,8))];
 const second=[...Array.from({length:8},(_,i)=>bit(size-1-i,8)),...Array.from({length:7},(_,i)=>bit(8,size-7+i))];
 const value=bits=>bits.reduce((sum,b,i)=>sum|(b<<i),0)^0x5412;
 assert.equal(value(first),value(second));
 const format=value(first);
 assert.equal(format>>>13,0,'level M');
 let rem=format>>>10;
 for(let i=0;i<10;i++) rem=(rem<<1)^((rem>>>9)*0x537);
 assert.equal(rem,format&0x3ff,'BCH code');
 assert.equal(bit(8,size-8),1,'the dark module');
 // The symbols OpenCV 5.1's QR decoder read back as their texts when this was written (#1379); a change to the encoder
 // that changes them is checked with a decoder again.
 const digest=text=>createHash('sha256').update(qrModules(text).map(row=>row.map(Number).join('')).join('\n')).digest('hex');
 assert.equal(digest(link),'cf3976fb7a74911a88b440290843a18b35b2b117140181b557a980cc7ac0ada4');
 assert.equal(digest('hi'),'81240590f3a630b03aa70a8aaf521ec30c4911af3307da27eeb2126afcb5b39a');
 // Up to version 15; longer than that is refused.
 assert.equal(qrModules('w'.repeat(400)).length,77);
 assert.throws(()=>qrModules('w'.repeat(500)),/too long/);
 assert.match(qrPath(modules),/^M4 4h1v1h-1z/);
});

test('a Plan card\'s cover takes a photo only as the gate read it from the library, never one a page names (#1775)',async()=>{
 /** @type {Array<{body:any}>} */
 const seen=[];
 const covering={...store,setCover:async(by,card,body)=>{ seen.push({body}); return {cover:{photo:body.photo,size:'half'}}; }};
 const server=planBoardServer({key,store:covering});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const coverPort=server.address().port;
 try {
  const card='70000000-0000-4000-8000-0000000000cc';
  const url=`http://127.0.0.1:${coverPort}/api/cards/${card}/cover`;
  const photo={id:'sea1',image:'https://images.example/sea1.png',thumb:'https://images.example/sea1-small.png',link:'https://library.example/photos/sea1',by:'Mona Ali',byLink:'https://library.example/@mona'};
  // The photo the gate read reaches the store as the photo it is.
  let answer=await fetch(url,{method:'PUT',headers:gate({'x-gtmworks-role':'contributor',[photoHeaders.photo]:Buffer.from(JSON.stringify(photo)).toString('base64url')})});
  assert.equal(answer.status,200);
  assert.deepEqual(seen.at(-1)?.body,{photo});
  // A photo a page writes in the body is refused, and the store is not asked.
  let asked=seen.length;
  answer=await fetch(url,{method:'PUT',headers:gate({'x-gtmworks-role':'contributor','content-type':'application/json'}),body:JSON.stringify({photo})});
  assert.deepEqual([answer.status,await answer.json()],[400,{error:'photoInvalid'}]);
  assert.equal(seen.length,asked);
  // A page's own header is not the gate's: the Add-on asks for a body instead, which this page has not sent.
  answer=await fetch(url,{method:'PUT',headers:gate({'x-gtmworks-role':'contributor',[photoHeaders.chosen]:'sea1'})});
  assert.equal(answer.status,415);
  assert.equal(seen.length,asked);
  // A colour still goes on as it did, with no photo named.
  answer=await fetch(url,{method:'PUT',headers:gate({'x-gtmworks-role':'contributor','content-type':'application/json'}),body:JSON.stringify({colour:'teal'})});
  assert.equal(answer.status,200);
  assert.deepEqual(seen.at(-1)?.body,{attachment:undefined,colour:'teal',size:undefined});
 } finally { server.closeAllConnections(); server.close(); }
});

test('a Plan card\'s export carries its own email address only once the install receives email, and only to a person who may write (#1379, #1396)',async()=>{
 const card='70000000-0000-4000-8000-0000000000aa';
 // The store says whether the person may change the card: a Member or Admin of its board, never a Company Viewer.
 const exporting={...store,card:async(by,id)=>({id,name:'Brief',number:3,changes:id===card&&by.role!=='viewer'})};
 const readOnly='70000000-0000-4000-8000-0000000000bb';
 const server=planBoardServer({key,store:exporting});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const exportPort=server.address().port;
 try {
  // The gate names the domain the install receives email at once its owner set receiving (contract.mjs gateHeaders.receiving).
  const receiving={'x-gtmworks-receiving':'in.gtm.example.com'};
  const read=async(role,id=card,over=receiving)=>(await fetch(`http://127.0.0.1:${exportPort}/api/cards/${id}`,{headers:gate({'x-gtmworks-role':role,...over})})).json();
  // The person's own address for the card (#1396): the card's id, the person's, and the install key's mark of both.
  const address=cardEmail(key,'in.gtm.example.com',card,person);
  assert.match(address,/^[a-z2-7]{26}\.[a-z2-7]{26}\.[a-z2-7]{10}@in\.gtm\.example\.com$/);
  assert.deepEqual(await read('contributor'),{id:card,name:'Brief',number:3,email:address});
  // Another key, or another person, makes another address: an address is not made from the ids alone.
  assert.notEqual(cardEmail(randomBytes(32).toString('hex'),'in.gtm.example.com',card,person),address);
  assert.notEqual(cardEmail(key,'in.gtm.example.com',card,'20000000-0000-4000-8000-0000000000ff'),address);
  assert.deepEqual(await read('viewer'),{id:card,name:'Brief',number:3});
  // No receiving domain, or one that is not a domain: no address.
  assert.deepEqual(await read('contributor',card,{}),{id:card,name:'Brief',number:3});
  assert.deepEqual(await read('contributor',card,{'x-gtmworks-receiving':'in..example'}),{id:card,name:'Brief',number:3});
  // A Contributor who only reads the card's board, or observes it, is given no address.
  assert.deepEqual(await read('contributor',readOnly),{id:readOnly,name:'Brief',number:3});
 } finally {
  server.closeAllConnections(); server.close();
 }
});

test('a board\'s socket tells its page when a card a mirror on the board shows was changed, and its page script is the QR module it loads (#1379)',{timeout:10000},async()=>{
 const said=await new Promise((resolve,reject)=>{
  const offered=randomBytes(16).toString('base64');
  const asked=request({host:'127.0.0.1',port,path:`/live?board=${plan.id}`,headers:{...gate(),connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':offered}});
  asked.on('upgrade',(_,socket,early)=>{
   let got=early;
   const texts=[];
   const read=()=>{
    while(got.length>=2&&got.length>=2+(got[1]&0x7f)) { texts.push(got.subarray(2,2+(got[1]&0x7f)).toString('utf8')); got=got.subarray(2+(got[1]&0x7f)); }
    if(texts.length===1&&!read.told) { read.told=true; watching.get(plan.id)?.mirror?.(); }
    if(texts.length>=2) { socket.destroy(); resolve(texts.map(text=>JSON.parse(text).kind)); }
   };
   socket.on('data',data=>{ got=Buffer.concat([got,data]); read(); });
   read();
  });
  asked.on('response',answer=>reject(new Error(`answered ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 assert.deepEqual(said,['hello','mirror']);
 const served=await ask('/qr.mjs',gate());
 assert.equal(served.status,200);
 assert.match(served.headers.get('content-type'),/^text\/javascript/);
 assert.equal(await served.text(),readFileSync('addons/plan-board/public/qr.mjs','utf8'));
});

test('a hidden mirror names no card, in the board read, a card read and its card.created entry, and a source board\'s change of who reads it wakes the boards holding its mirrors (#1688)',async()=>{
 const source='71000000-0000-4000-8000-0000000000a1', mirror='71000000-0000-4000-8000-0000000000a2';
 const sourceBoard='70000000-0000-4000-8000-0000000000a1', mirrorBoard='70000000-0000-4000-8000-0000000000a2';
 const boardRow={id:sourceBoard,name:'Ours',visibility:'private',description:'',template:false,closedAt:null,
  madeAt:'2026-12-05T00:00:00.000Z',madeBy:person,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'};
 /** The store's statements, answered as the database answers them for a person on the mirror's board, not on its source's. */
 const reader=(/** @type {string|null} */ on)=>{
  const db={changes:[],mirrors:new Set(),notes:[],mailing:false,took:()=>{},query:async(/** @type {string} */ sql)=>{
   if(sql.startsWith('select c.id,c.board_id as board,b.name')) return [{id:source,board:sourceBoard,name:'Secret plan',number:1,due:null,complete:false,archived:false,location:null,labels:[]}];
   if(/^select b\.id from plan_board\.boards b where b\.id=\$1 and b\.company_id=\$2/.test(sql)) return [{id:sourceBoard}];
   if(/^select b\.id,b\.name,b\.visibility/.test(sql)) return [boardRow];
   if(/^select role from plan_board\.members/.test(sql)) return on?[{role:on}]:[];
   return [];
  }};
  return {db,by:{person,company,role:'contributor'}};
 };
 const cardOfMirror=(/** @type {string|null} */ mirrorOf)=>({id:mirror,name:null,position:1,start:null,due:null,complete:false,description:'',number:1,template:false,mirrorOf,
  comments:0,voters:[],fields:{},members:[],labels:[],checklists:[],attachments:[],cover:null,stickers:[]});
 // A person who does not read the source board is told the card is a mirror and nothing else of it: no source id.
 const outside=reader(null);
 const hidden=await mirrored(outside.db,outside.by,[cardOfMirror(source)]);
 assert.equal(hidden[0].mirrorOf,true);
 assert.deepEqual(hidden[0].mirror,{hidden:true});
 // One who reads the source board is shown it, and told the card it is.
 const member=reader('observer');
 const shown=await mirrored(member.db,member.by,[cardOfMirror(source)]);
 assert.equal(shown[0].mirrorOf,source);
 assert.equal(shown[0].mirror.hidden,false);
 assert.equal(shown[0].mirror.name,'Secret plan');
 // A card's own read names no source, whoever asks.
 const cardDb={changes:[],mirrors:new Set(),took:()=>{},query:async(/** @type {string} */ sql)=>{
  if(sql.startsWith('select c.id,c.list_id as "list"')) return [cardOfMirror(source)];
  return [];
 }};
 assert.equal((await cardRead(/** @type {any} */(cardDb),mirror)).mirrorOf,true);
 // The boards with a mirror of a card of the source board are the ones told once the change commits.
 const mirrorDb={mirrors:new Set(),query:async(/** @type {string} */ sql)=>sql.startsWith('select distinct m.board_id as board')?[{board:mirrorBoard}]:[]};
 await mirrorsOfBoard(/** @type {any} */(mirrorDb),sourceBoard);
 assert.deepEqual([...mirrorDb.mirrors],[mirrorBoard]);
 // A board made private wakes them; a change to what it already is writes nothing and wakes no one.
 const menuDb=(/** @type {{changes:unknown[],mirrors:Set<string>,notes:unknown[],mailing:boolean,took:()=>void,query:(sql:string,params?:unknown[])=>Promise<unknown[]>}} */ db)=>boardMenuStore({inCompany:(/** @type {unknown} */ _by,/** @type {(db:unknown)=>unknown} */ work)=>work(db)});
 let visibility='company';
 const changeDb={changes:[],mirrors:new Set(),notes:[],mailing:false,took:()=>{},query:async(/** @type {string} */ sql,params=[])=>{
  if(/^select b\.id from plan_board\.boards b where b\.id=\$1 and b\.company_id=\$2 for update/.test(sql)) return [{id:sourceBoard}];
  if(/^select b\.id,b\.name,b\.visibility/.test(sql)) return [{...boardRow,visibility}];
  if(/^select role from plan_board\.members/.test(sql)) return [];
  if(/^update plan_board\.boards set visibility=\$2/.test(sql)) { visibility=/** @type {string} */(params[1]); return []; }
  if(sql.startsWith('with a as (insert into plan_board.activity')) return [{id:1,kind:params[5],at:'2026-12-09T00:00:00.000Z',list:params[2],card:params[3],before:null,after:null,undo:null,reverses:null,person:{id:person},agent:null,rule:null,board:params[1]}];
  if(sql.startsWith('select distinct m.board_id as board')) return [{board:mirrorBoard}];
  return [];
 }};
 assert.deepEqual(await menuDb(changeDb).changeBoard({person,company,role:'owner'},sourceBoard,{visibility:'private'}),{id:sourceBoard,visibility:'private'});
 assert.deepEqual([...changeDb.mirrors],[mirrorBoard]);
 changeDb.mirrors.clear();
 await menuDb(changeDb).changeBoard({person,company,role:'owner'},sourceBoard,{visibility:'private'});
 assert.deepEqual([...changeDb.mirrors],[]);
});

test('a comment\'s mentions are read from its text each once, as a description writes one, and its reactions are the fixed set the store takes and the database\'s check lets through (#1376, #3703)',()=>{
 const one='20000000-0000-0000-0000-000000000001', two='20000000-0000-0000-0000-000000000002';
 const at=(/** @type {string} */ id,name='Sara')=>`[@${name}](mention:${id})`;
 assert.deepEqual(mentionsIn(`${at(two)} and ${at(one.toUpperCase())} and ${at(two,'S')} [@x](mention:nobody) <@${one}>`),[two,one]);
 // The page reads a comment's mention as a description's (public/markdown.js).
 assert.deepEqual(globalThis.planBoardMarkdown.read(`Hi ${at(one)}`),[{kind:'paragraph',inline:[{kind:'text',text:'Hi '},{kind:'mention',person:one,name:'Sara'}]}]);
 assert.equal(longestComment,16384);
 // The database keeps a reaction one emoji's length and without a space (0037_reaction_emoji.sql); the store takes only
 // the eight quick ones and each the editor names (#3703).
 const migration=readFileSync('addons/plan-board/migrations/0037_reaction_emoji.sql','utf8');
 assert.match(migration,/char_length\(emoji\) between 1 and 8 and emoji !~ '\\s'/);
 for(const emoji of reactions) assert.ok(emoji.length>=1&&emoji.length<=8&&!/\s/.test(emoji),`${emoji} passes the database's check`);
 for(const emoji of quickReactions) assert.ok(reactions.includes(emoji),`${emoji} is a quick reaction the store takes`);
 assert.ok(reactions.includes('🦄')&&!reactions.includes('🦖'));
 assert.ok(Object.isFrozen(reactions));
});

test('a comment box writes each mention as the person\'s name and keeps it as a mention of them, two people of one name each their own (#1376)',()=>{
 const one='20000000-0000-0000-0000-000000000001', two='20000000-0000-0000-0000-000000000002', three='20000000-0000-0000-0000-000000000003';
 const names={[one]:'Sara',[two]:'Sara',[three]:'Sara Ali'};
 const box=globalThis.planBoardMarkdown.mentions(id=>names[id]);
 const body=`[@Sara](mention:${one}) and [@Sara](mention:${two}), again [@Sara](mention:${one})`;
 const written=box.written(body);
 assert.equal(written,'@Sara and @Sara (2), again @Sara');
 // Saved unchanged, each mention is the person it was; a third person whose name starts with theirs is their own too.
 assert.equal(box.kept(written),body);
 assert.equal(box.kept(`${written} @${box.handle({id:three,name:'Sara Ali'})}`),`${body} [@Sara Ali](mention:${three})`);
 // A name no longer after an @ is text.
 assert.equal(box.kept('Sara (2) was here'),'Sara (2) was here');
 // An address with the name after its @ is not a mention.
 assert.equal(box.kept('write to team@Sara.example or @Sara'),`write to team@Sara.example or [@Sara](mention:${one})`);
});

test('a Guest, passed by the gate with the standing guest, lands on their boards before anything is answered, makes none, and a Company Administrator alone has the Guests page (#1371)',async()=>{
 const asked=[];
 const guests=[{id:person,name:'Sara <Guest>',boards:[{id:plan.id,name:'Content plan',role:'member'}]}];
 const guestStore={...store,
  arrived:async by=>{ asked.push(['arrived',by.role]); return []; },
  boards:async by=>{ asked.push(['boards',by.role]); return by.role==='guest'?[shown(boards[0])]:boards.filter(board=>board.company===by.company).map(shown); },
  guests:async by=>{ if(by.role!=='owner') throw new Refused(403,'adminOnly'); return guests; },
  removeGuest:async(by,id)=>{ asked.push(['removed',id]); guests.length=0; return {id}; },
 };
 const own=planBoardServer({key,store:guestStore});
 await new Promise(resolve=>own.listen(0,'127.0.0.1',resolve));
 const ownPort=own.address().port;
 const at=(path,headers,init={})=>fetch(`http://127.0.0.1:${ownPort}${path}`,{headers,redirect:'manual',...init});
 try {
  const guest=gate({'x-gtmworks-role':'guest'});
  assert.equal((await (await at('/api/me',guest)).json()).role,'guest','the gate\'s guest standing is a standing the Add-on takes');
  const home=await (await at('/',guest)).text();
  // The boards' page reads the open boards and the closed ones (#1381), each after the Guest has arrived.
  assert.deepEqual(asked.slice(-4),[['arrived','guest'],['arrived','guest'],['boards','guest'],['boards','guest']],'arrived is asked first, on each request');
  assert.match(home,/Open Content plan/);
  assert.doesNotMatch(home,/<form class="make"/,'a Guest is offered no board to make');
  assert.doesNotMatch(home,/href="guests"/);
  assert.equal((await at('/boards',{...guest,'content-type':'application/x-www-form-urlencoded'},{method:'POST',body:'name=Mine'})).status,404);
  assert.deepEqual(await (await at('/api/boards',{...guest,'content-type':'application/json'},{method:'POST',body:'{"name":"Mine"}'})).json(),{error:'readOnly'});
  assert.equal((await at('/guests',guest)).status,404);
  // A Member who is no Company Administrator gets the missing page too, and is never asked to arrive.
  const before=asked.length;
  assert.equal((await at('/guests',gate({'x-gtmworks-role':'manager'}))).status,404);
  assert.equal(asked.length,before);
  // The Company Administrator sees the link, the page, and removes a Guest by its form.
  const owner=gate({'x-gtmworks-role':'owner'});
  // The link is the left navigation's, in its Install owner group (#3704).
  assert.match(await (await at('/',owner)).text(),/<a href="guests">[^]*?<span>Guests<\/span><\/a>/);
  const page=await (await at('/guests',owner)).text();
  assert.match(page,/<bdi class="who">Sara &#60;Guest&#62;<\/bdi>/);
  assert.match(page,/<a href="b\/70000000-0000-4000-8000-000000000001"><bdi>Content plan<\/bdi><\/a> <span class="note">Member<\/span>/);
  assert.match(page,/<form method="post" action="guests\/20000000-0000-0000-0000-000000000004\/remove">/);
  const removed=await at(`/guests/${person}/remove`,owner,{method:'POST'});
  assert.equal(removed.status,303);
  assert.equal(removed.headers.get('location'),'/c/pq-learning/plan/addon/guests?removed=Sara%20%3CGuest%3E');
  assert.deepEqual(asked.at(-1),['removed',person]);
  const after=await (await at('/guests?removed=Sara%20%3CGuest%3E',owner)).text();
  assert.match(after,/<p class="said" role="status">Sara &#60;Guest&#62; is no longer a Guest of the Company\.<\/p>/);
  assert.match(after,/The Company has no Guests\./);
 } finally { own.closeAllConnections(); own.close(); }
});

test('a Guest\'s request for a file of the page runs neither arrival, at its own address or under the assets name; a page or the API runs both, first (#1772)',async()=>{
 const asked=[];
 const arrivingStore={...store,
  arrived:async by=>{ asked.push(['arrived',by.role]); return []; },
  importedArrived:async by=>{ asked.push(['importedArrived',by.role]); },
 };
 const own=planBoardServer({key,store:arrivingStore});
 await new Promise(resolve=>own.listen(0,'127.0.0.1',resolve));
 const ownPort=own.address().port;
 const at=(path,headers)=>fetch(`http://127.0.0.1:${ownPort}${path}`,{headers,redirect:'manual'});
 try {
  const guest=gate({'x-gtmworks-role':'guest'});
  for(const path of ['/app.js','/page/start.js','/page/areas.js','/page/lists.js','/markdown.js','/tokens.css','/styles/base.css','/qr.mjs','/sw.js']) {
   for(const address of [path,`/${assetsPath}${path}`]) {
    const served=await at(address,guest);
    assert.equal(served.status,200,address);
    await served.arrayBuffer();
   }
  }
  assert.deepEqual(asked,[],'no file of the page runs an arrival');
  // A file under the assets name the Add-on does not have, an old page's or one no page links, is not found at once and
  // runs nothing else of the Add-on: the gate may have let it through on a kept admission (#2801).
  for(const address of [`/${assetsPath}/page/gone.js`,'/assets/0123456789abcdef/app.js']) {
   const missing=await at(address,guest);
   assert.equal(missing.status,404,address);
   await missing.arrayBuffer();
  }
  assert.deepEqual(asked,[],'no missing file runs an arrival');
  // The boards' page and the API still run both, the Guest's arrival first: a Guest's first board request settles their boards.
  for(const path of ['/','/api/me']) {
   asked.length=0;
   await (await at(path,guest)).arrayBuffer();
   assert.deepEqual(asked.slice(0,2),[['arrived','guest'],['importedArrived','guest']],path);
  }
 } finally { own.closeAllConnections(); own.close(); }
});

test('the Company\'s name reaches the Add-on as the gate wrote it, with accents too, and a broken one is no name (#2360)',()=>{
 const headers=over=>Object.fromEntries(Object.entries(gate(over)).filter(([,value])=>value!==undefined));
 for(const name of ['PQ Learning','Spółka PQ','  spaced  name  ']) {
  const said=Buffer.from(name,'utf8').toString('base64url');
  const read=cameThroughGate(headers({'x-gtmworks-company-name':said}),key);
  assert.equal(read?.companyName,name.replace(/\s+/g,' ').trim());
  assert.equal(companyNameOf(said),name.replace(/\s+/g,' ').trim());
 }
 assert.equal(cameThroughGate(headers(),key)?.companyName,'');
 for(const broken of ['not base64!','a','%%%','']) assert.equal(companyNameOf(broken),'',broken);
 // A name longer than 200 characters, or one whose bytes did not survive, is no name.
 assert.equal(companyNameOf(Buffer.from('x'.repeat(201),'utf8').toString('base64url')),'');
 assert.equal(companyNameOf(Buffer.from('x'.repeat(200),'utf8').toString('base64url')),'x'.repeat(200));
});

test('the gate\'s turn-on of the Plan board reaches the Add-on as it was written, none when it names none, and a malformed one is no gate\'s (#1628)',()=>{
 const headers=over=>Object.fromEntries(Object.entries(gate(over)).filter(([,value])=>value!==undefined));
 // As Postgres writes a timestamptz through the gate's client, to the microsecond.
 for(const since of ['2026-12-05T21:58:08.123456+00:00','2026-12-05 21:58:08+02','2026-12-05T21:58:08Z']) {
  assert.equal(cameThroughGate(headers({'x-gtmworks-on-since':since}),key)?.onSince,since);
 }
 assert.equal(cameThroughGate(headers(),key)?.onSince,null);
 for(const since of ['yesterday','2026-12-05','2026-12-05T21:58:08','2026-12-05T21:58:08.1234567Z']) {
  assert.equal(cameThroughGate(headers({'x-gtmworks-on-since':since}),key),null,since);
 }
});

test('the turn-on the gate names reaches the store with the person, unchanged, and none when it names none (#1628)',async()=>{
 const boards=store.boards;
 /** @type {unknown[]} */ const asked=[];
 store.boards=async by=>{ asked.push(by.onSince); return []; };
 try {
  const since='2026-12-05T21:58:08.123456+00:00';
  assert.equal((await ask('/api/boards',gate({'x-gtmworks-on-since':since}))).status,200);
  assert.equal((await ask('/api/boards',gate())).status,200);
  assert.deepEqual(asked,[since,null]);
 } finally { store.boards=boards; }
});

test('a page or a read the store refuses as missing, the Plan board turned off for the Company meanwhile, is the missing page, not a failure (#1628)',async()=>{
 const boards=store.boards;
 store.boards=async()=>{ throw new Refused(404,'notFound'); };
 try {
  for(const path of ['/','/api/boards']) {
   const answer=await ask(path,gate());
   assert.equal(answer.status,404,path);
  }
  // A board with no name shows the boards again: read before its answer starts, so a refusal is still the missing page.
  const unnamed=await fetch(`http://127.0.0.1:${port}/boards`,{method:'POST',headers:{...gate({'x-gtmworks-role':'contributor'}),'content-type':'application/x-www-form-urlencoded'},body:'name=%20%20'});
  assert.equal(unnamed.status,404);
 } finally { store.boards=boards; }
});

test('every kind of a board\'s activity is the database\'s list, and the Activity panel has a sentence for each in the catalogue (#1381, #1376)',()=>{
 // The list the last migration to set it checks.
 const migrations=readdirSync('addons/plan-board/migrations').filter(name=>name.endsWith('.sql')).sort().map(name=>readFileSync(`addons/plan-board/migrations/${name}`,'utf8')).join('\n');
 const checked=[...migrations.matchAll(/add constraint activity_kind_check check \(kind in \(([^)]*)\)\)/g)].at(-1)[1];
 assert.deepEqual([...checked.matchAll(/'([^']+)'/g)].map(match=>match[1]),[...activityKinds]);
 const sentences=/const sentenceKeys = \{([^}]*)\};/.exec(readFileSync('addons/plan-board/public/page/activity-words.js','utf8'))?.[1]??'';
 const page=addonCode(['addons/plan-board/public/page']).join('\n');
 const {en}=catalogues;
 for(const kind of activityKinds) {
  const key=new RegExp(`'${kind.replace('.','\\.')}': '([A-Za-z]+)'`).exec(sentences)?.[1];
  assert.ok(key&&key in en,`${kind} has a sentence`);
 }
 // Each setting's every value has its words.
 for(const [name,values] of Object.entries(boardSettings)) for(const value of values) if(typeof value==='string') assert.ok(new RegExp(`\\b${value}: '[A-Za-z]+'`).test(page),`${name} ${value}`);
});

test('who may comment and who may add members follow the board\'s settings, for every role (#1381)',()=>{
 const settings=(/** @type {Record<string,unknown>} */ changed)=>({commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off',...changed});
 const board=(role,more={})=>({id:'b',name:'B',visibility:'company',role,member:role!==null,reads:true,closed:false,description:'',madeAt:'',madeBy:'',settings:settings({}),...more});
 const by={person,company,role:'contributor'}, visitor={person:'',company,role:'visitor'};
 const roles=['admin','member','observer',null];
 const comments=(commenting,asker=by,more={})=>roles.map(role=>mayComment(board(role,{...more,settings:settings({commenting})}),asker));
 assert.deepEqual(comments('disabled'),[false,false,false,false]);
 assert.deepEqual(comments('members'),[true,true,false,false]);
 assert.deepEqual(comments('observers'),[true,true,true,false]);
 assert.deepEqual(comments('company'),[true,true,true,true]);
 assert.deepEqual(comments('public'),[true,true,true,true]);
 // A visitor has no person; nobody comments on a closed board or one they do not read.
 assert.equal(mayComment(board(null,{visibility:'public',settings:settings({commenting:'public'})}),visitor),false);
 // A Company Viewer writes nothing (GLOSSARY "Viewer"), whatever the setting and their role there, by the page or by email.
 for(const commenting of ['nobody','members','observers','company','public']) assert.deepEqual(comments(commenting,{...by,role:'viewer'}),roles.map(()=>false),commenting);
 assert.deepEqual(comments('company',by,{closed:true}),[false,false,false,false]);
 assert.deepEqual(comments('company',by,{reads:false}),[false,false,false,false]);
 // Adding members: Admins always; Members when the board says so, and only those on it; never on a closed board.
 const adds=(addingMembers,more={})=>roles.map(role=>mayAdd(board(role,{...more,settings:settings({addingMembers})})));
 assert.deepEqual(adds('admins'),[true,false,false,false]);
 assert.deepEqual(adds('members'),[true,true,false,false]);
 assert.equal(mayAdd(board('member',{member:false,settings:settings({addingMembers:'members'})})),false);
 assert.deepEqual(adds('members',{closed:true}),[false,false,false,false]);
});

test('a Plan card\'s image is a PNG, JPEG, GIF or WebP by its own bytes, whatever it is called, and anything else is not one (#1373)',()=>{
 const bytes=(/** @type {string} */ hex)=>Buffer.from(hex,'hex');
 assert.equal(imageType(bytes('89504e470d0a1a0a0000000d49484452')),'image/png');
 assert.equal(imageType(bytes('ffd8ffe000104a464946')),'image/jpeg');
 assert.equal(imageType(Buffer.from('GIF87a\x01\x00','latin1')),'image/gif');
 assert.equal(imageType(Buffer.from('GIF89a\x01\x00','latin1')),'image/gif');
 assert.equal(imageType(Buffer.concat([Buffer.from('RIFF'),bytes('24000000'),Buffer.from('WEBPVP8 ')])),'image/webp');
 for(const other of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ','latin1'),bytes('ffd8'),Buffer.alloc(0)])
  assert.equal(imageType(other),null,other.toString('latin1'));
});

test('a visitor of a public board is served every file its page links and every module those read, and nothing outside the page\'s own files (#1829)',async()=>{
 const visitor=gate({'x-gtmworks-person':'','x-gtmworks-role':'visitor'});
 const html=await (await ask(`/b/${open.id}`,visitor)).text();
 // The board's own look is one part per area under public/styles/, each linked (#2402).
 // They are linked as one stylesheet (#2801), which holds each of them.
 const linked=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(found=>new URL(/** @type {string} */(found[1]),'http://plan-board/').pathname);
 assert.deepEqual(linked,[`/${assetsPath}/sheets.css`]);
 for(const name of readdirSync('addons/plan-board/public/styles')) assert.ok(sheetsIn('sheets.css').includes(`styles/${name}`),name);
 // What the page links (its stylesheets and scripts), and every module those import in turn (its areas through
 // page/areas.js), by its path under the Add-on.
 const waiting=[...html.matchAll(/<(?:link [^>]*href|script [^>]*src)="([^"]+)"/g)].map(found=>found[1]);
 const served=new Set();
 while(waiting.length) {
  const path=new URL(/** @type {string} */(waiting.pop()),'http://plan-board/').pathname;
  if(served.has(path)) continue;
  served.add(path);
  assert.ok(visitorPath.test(path),`the gate passes a visitor ${path}`);
  const answer=await ask(path,visitor);
  assert.equal(answer.status,200,path);
  if(/\.m?js$/.test(path)) {
   const code=await answer.text();
   for(const found of code.matchAll(/(?:from |import\()\s*['"`](\.{1,2}\/[^'"`$]+)['"`]/g)) waiting.push(new URL(found[1],`http://plan-board${path}`).pathname);
  } else await answer.arrayBuffer();
 }
 // Its one script and the chunks it imports (#3452), which hold every module of a visitor's board page.
 for(const path of ['/built/start-visitor.js','/built/common.js','/built/board.js','/sheets.css']) assert.ok(served.has(`/${assetsPath}${path}`),path);
 // A path of the page's files' shape that is no file of public/ is the missing page; one of no such shape the gate refuses.
 for(const path of ['/pages.mjs','/contract.mjs','/page/nothing.js','/nothing.css']) assert.equal((await ask(path,visitor)).status,404,path);
 for(const path of ['/pages.mjs','/contract.mjs']) assert.equal((await ask(path,gate())).status,404,`${path}: the Add-on's server code is nobody's`);
});

test('a page opened cold asks for one stylesheet and one bundled script, and names every chunk it imports at once (#2801, #3452)',async()=>{
 for(const [path,headers,sheet] of [[`/b/${plan.id}`,gate(),'sheets-bell.css'],[`/b/${open.id}`,gate({'x-gtmworks-person':'','x-gtmworks-role':'visitor'}),'sheets.css']]) {
  const html=await (await ask(path,headers)).text();
  // One stylesheet: the files the page linked one by one before, joined in their order, so the cascade is theirs.
  const linked=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(found=>found[1]);
  assert.deepEqual(linked,[`${assetsPath}/${sheet}`],path);
  const held=sheetsIn(sheet);
  assert.deepEqual(held.slice(0,2),['tokens.css','styles/base.css']);
  assert.equal(held.at(-1)==='bell.css',sheet.includes('bell'));
  const body=(await (await ask(`/${assetsPath}/${sheet}`,headers)).text());
  assert.equal(body,held.map(file=>`/* ${file} */\n${fileAt(`/${file}`)?.file.body.toString('utf8')}\n`).join(''));
  // One script, the page's bundle (#3452), and it and every chunk it imports named once in the head, so none waits for
  // the file that imports it: a handful of files where the page asked for about 95 modules.
  const preloaded=[...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map(found=>found[1]);
  const scripts=[...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map(found=>/** @type {string} */(found[1]).slice(assetsPath.length));
  const own=headers['x-gtmworks-role']==='visitor'?'/built/start-visitor.js':'/built/start.js';
  assert.deepEqual(scripts,[own],path);
  assert.deepEqual(preloaded,pageScript('start',own.includes('visitor')).map(named=>`${assetsPath}${named}`),path);
  for(const named of [own,'/built/common.js','/built/board.js']) assert.ok(preloaded.includes(`${assetsPath}${named}`),`${path} ${named}`);
  assert.ok(preloaded.length<=5,`${path}: ${preloaded.length} files`);
  assert.equal(new Set(preloaded).size,preloaded.length);
  assert.ok(!preloaded.some(named=>named.includes('saved-searches')),'a module imported only when needed waits until then');
  // The board itself is asked for beside them, once, at the address and with the credentials the page's own first read asks
  // it (page/shared.js requestOf), or the browser would read it twice: it waited for every script before (#4312).
  const first=[...html.matchAll(/<link rel="preload" as="fetch" crossorigin="anonymous" href="([^"]+)">/g)].map(found=>found[1]);
  assert.deepEqual(first,[`api/boards/${path.slice('/b/'.length)}`],path);
  assert.ok(html.indexOf('<base ')<html.indexOf(first[0])&&html.indexOf(first[0])<html.indexOf('rel="stylesheet"'),'after the address it is read under, ahead of what the page waits for');
 }
 // Every page's script holds its modules, in their order, and imports nothing but another of the bundle's chunks.
 for(const [script,visitor] of [['',false],['',true],['start',false],['start',true],['home',false],['me',false],['board-import',false],['company-views',false]]) {
  for(const named of pageScript(/** @type {string} */(script),/** @type {boolean} */(visitor))) {
   const code=/** @type {any} */(fileAt(named)).file.body.toString('utf8');
   for(const found of code.matchAll(/(?:^import .*? from |import\()"(\.{1,2}\/[^"]+)"/gm)) assert.match(new URL(found[1],`http://plan-board${named}`).pathname,/^\/built\/[a-z0-9-]+\.js$/,`${named} imports ${found[1]}`);
  }
 }
 const board=/** @type {any} */(fileAt('/built/board.js')).file.body.toString('utf8');
 for(const named of ['page/areas.js','page/lists.js','page/board-menu.js','card-filter.mjs']) assert.ok(board.includes(`// ${named}\n`),`the board's chunk holds ${named}`);
 const common=/** @type {any} */(fileAt('/built/common.js')).file.body.toString('utf8');
 for(const named of ['markdown.js','app.js','page/shared.js','page/notes-live.js','page/push-client.js','page/menus.js','page/wired.js']) assert.ok(common.includes(`// ${named}\n`),`the common chunk holds ${named}`);
});

test('a visitor opens a public board\'s Plan card at its own address, and gets the missing page for any other board\'s (#1644)',async()=>{
 const visitor=gate({'x-gtmworks-person':'','x-gtmworks-role':'visitor'});
 // The gate passes the card's address on for a visitor, as it does a board's page (contract.mjs).
 assert.ok(visitorPath.test(`/c/${openCard}`));
 assert.ok(visitorPath.test(`/c/${openCard.toUpperCase()}`));
 for(const path of [`/c/${openCard}/x`,'/c/not-a-card',`/c/${openCard}/members`,`/api/cards/${openCard}`]) assert.ok(!visitorPath.test(path),path);
 const page=await ask(`/c/${openCard}`,visitor);
 assert.equal(page.status,200);
 const html=await page.text();
 assert.match(html,/<h1 id="board-name"><bdi>Open plan<\/bdi><\/h1>/);
 assert.match(html,new RegExp(`data-card="${openCard}"`),'the card is open on its board');
 assert.match(html,/data-can-change="false"/,'read only');
 assert.match(html,/data-visitor="true"/);
 // A card of a board that is not public, or no card at all, is the gate's own missing page, as a non-public board is.
 for(const path of [`/c/${planCard}`,'/c/71000000-0000-4000-8000-000000000009']) {
  const closed=await ask(path,visitor);
  assert.equal(closed.status,404,path);
  assert.equal(await closed.text(),'Not found',`${path}: nothing of the board`);
 }
 // A HEAD is answered as its GET, with no body; a visitor writes nothing at the card's address.
 for(const [card,status] of [[openCard,200],[planCard,404]]) assert.equal((await fetch(`http://127.0.0.1:${port}/c/${card}`,{method:'HEAD',headers:visitor})).status,status,`HEAD ${card}`);
 assert.equal((await fetch(`http://127.0.0.1:${port}/c/${openCard}`,{method:'POST',headers:visitor})).status,404);
 // A Member of the Company opens either card at its address.
 for(const card of [openCard,planCard]) assert.equal((await ask(`/c/${card}`,gate())).status,200,card);
});

test('a Plan card\'s embed view is its front and its description alone, read-only, at its own address and frameable by another site (#1789)',async()=>{
 const member=await ask(`/c/${planCard}?embed`,gate());
 assert.equal(member.status,200);
 const html=await member.text();
 // Its front — its labels, its name, its dates, its description's mark and its members — and its description, drawn by
 // the Add-On with no script, so nothing in it is pressed or changed.
 assert.match(html,/<body class="card-embed">/);
 assert.match(html,/class="front-labels named"[^]*class="chip label pattern-sky"[^]*Video[^]*class="chip label pattern-green"/);
 assert.match(html,/class="card-title" dir="auto"><bdi>A &#60;b&#62;card&#60;\/b&#62;<\/bdi><\/h1>/);
 assert.match(html,/class="badge dates-badge due"[^]*Due /);
 assert.match(html,/data-initials="RT"/);
 assert.match(html,/title="Reviewer Two"/);
 assert.match(html,/<strong>bold<\/strong>/);
 assert.match(html,/<li><p dir="auto">one<\/p><\/li>/);
 assert.match(html,/&#60;script&#62;alert\(1\)&#60;\/script&#62;/, 'a description is never HTML');
 assert.doesNotMatch(html,/<script/i,'the embed has no script at all');
 assert.match(html,new RegExp(`<a class="button" id="embed-open" href="/c/pq-learning/plan/c/${planCard}" target="_blank" rel="noopener noreferrer">Open card</a>`));
 assert.match(html,new RegExp(`data-board="${plan.id}" data-card="${planCard}"`));
 assert.match(html,/<link rel="stylesheet" href="assets\/[0-9a-f]{16}\/sheets-embed\.css">/);
 assert.ok(sheetsIn('sheets-embed.css').includes('card-embed.css'));
 // The one address another site may frame (#1789, frame-ancestors.mjs): this answer alone, not the card's own page.
 assert.equal(member.headers.get('content-security-policy'),'frame-ancestors *');
 assert.equal(member.headers.get('x-frame-options'),null);
 const open=await ask(`/c/${planCard}`,gate());
 assert.equal(open.headers.get('content-security-policy'),"frame-ancestors 'self'");
 assert.equal(open.headers.get('x-frame-options'),'SAMEORIGIN');
 assert.match(await open.text(),new RegExp(`data-card="${planCard}"`),'the card\'s own page still opens the whole board');
 // A visitor's way in is the public board alone, as the card's own page is: the private board's embed is the missing page
 // and nothing of the card, and a card that is no card's is too.
 const visitor=gate({'x-gtmworks-person':'','x-gtmworks-role':'visitor'});
 assert.equal((await ask(`/c/${openCard}?embed`,visitor)).status,200);
 for(const path of [`/c/${planCard}?embed`,'/c/71000000-0000-4000-8000-000000000009?embed']) {
  const closed=await ask(path,visitor);
  assert.equal(closed.status,404,path);
  assert.equal(await closed.text(),'Not found',path);
 }
});

test('a mirror\'s embed shows the card it mirrors, and a hidden one says only that it is hidden (#1789)',async()=>{
 const {cardEmbedPage}=await import('../addons/plan-board/pages.mjs');
 const at={prefix:'/c/pq-learning/plan/addon',role:'viewer',person,company};
 const own={id:planCard,name:null,start:null,due:null,complete:false,description:null,labels:[],members:[],board:{id:plan.id,name:plan.name}};
 const mirrored=cardEmbedPage(at,{...own,mirror:{hidden:false,id:openCard,name:'A card elsewhere',due:dueLater,complete:false,labels:[{name:'Video',colour:'sky_bold'}]}});
 assert.match(mirrored,/A card elsewhere/);
 assert.match(mirrored,/Video/);
 assert.match(mirrored,/class="badge dates-badge due"/);
 assert.match(mirrored,new RegExp(`href="/c/pq-learning/plan/c/${openCard}" target="_blank" rel="noopener noreferrer"`));
 const hidden=cardEmbedPage(at,{...own,mirror:{hidden:true}});
 assert.match(hidden,new RegExp(catalogues.en.mirrorHidden));
 assert.doesNotMatch(hidden,/A card elsewhere|embed-open|Video/);
});

test('a Guest who reads a board makes no copy of it, and a Member\'s copy is made as before, its maker its Admin (#1768)',async()=>{
 const source='70000000-0000-4000-8000-000000000001', made='70000000-0000-4000-8000-0000000000c1', copiedFile='70000000-0000-4000-8000-0000000000f1';
 // The store's statements, answered as the database answers them for a board of the Company the person reads and is not on.
 const copier=(/** @type {string|null} */ on=null,/** @type {string|null} */ ground=null)=>{
  /** @type {Array<[string,unknown[]]>} */
  const asked=[];
  const db={changes:[],mirrors:new Set(),took:()=>{},query:async(/** @type {string} */ sql,/** @type {unknown[]} */ params=[])=>{
   asked.push([sql,params]);
   if(/^select b\.id from plan_board\.boards b where b\.id=\$1 and b\.company_id=\$2/.test(sql)) return [{id:source}];
   if(/^select b\.id,b\.name,b\.visibility/.test(sql)) return [{id:source,name:'Content plan',visibility:'company',description:'',template:false,closedAt:null,
    madeAt:'2026-12-05T00:00:00.000Z',madeBy:company,commenting:'members',addingMembers:'admins',companyEditing:false,showComplete:true,covers:true,cardCounts:false,cardAging:'off'}];
   if(/^select background_file as file,background_type as type/.test(sql)) return [{file:ground,type:ground?'image/png':null}];
   if(/^select role from plan_board\.members/.test(sql)) return on?[{role:on}]:[];
   if(/^insert into plan_board\.boards/.test(sql)) return [{id:made,name:params[1],made_at:new Date('2026-12-07T00:00:00Z'),visibility:params[3],template:false}];
   if(/^update plan_board\.boards set background_file=gen_random_uuid\(\)/.test(sql)) return [{file:copiedFile}];
   if(/insert into plan_board\.activity/.test(sql)) return [{at:'2026-12-07T00:00:00Z'}];
   return [];
  }};
  const store=boardMenuStore(/** @type {any} */({inCompany:(/** @type {unknown} */ _by,/** @type {(db:unknown)=>unknown} */ work)=>work(db)}));
  return {asked,copy:(/** @type {string} */ role)=>store.copyBoard({person,company,role},source,{name:'Mine'})};
 };
 // A Guest, on the board as its Member, is refused before the board is read: no board, membership or activity entry.
 const guest=copier('member');
 await assert.rejects(guest.copy('guest'),error=>error instanceof Refused&&error.status===403&&error.message==='readOnly');
 assert.deepEqual(guest.asked,[]);
 // A Company Viewer is refused the same.
 await assert.rejects(copier().copy('viewer'),error=>error instanceof Refused&&error.status===403);
 // A Member of the Company copies it, its maker its first Admin.
 const member=copier();
 assert.deepEqual(await member.copy('contributor'),{id:made,name:'Mine',madeAt:'2026-12-07T00:00:00.000Z',visibility:'company',role:'admin',starred:false,closed:false,template:false});
 const membership=member.asked.find(([sql])=>sql.startsWith('insert into plan_board.members'));
 assert.ok(membership?.[0].includes("'admin'"));
 assert.deepEqual(membership?.[1],[company,made,person]);
 assert.ok(member.asked.some(([sql,params])=>/insert into plan_board\.activity/.test(sql)&&params[5]==='board.created'));
 // A board whose background is an uploaded image copies it as a file of the copy's own (#1774), written by gtmworks's
 // worker from the source's file, so deleting either board deletes only its own.
 const image='70000000-0000-4000-8000-0000000000f0';
 const grounded=copier(null,image);
 await grounded.copy('contributor');
 const set=grounded.asked.find(([sql])=>sql.startsWith('update plan_board.boards set background_file'));
 assert.deepEqual(set?.[1],[made,'image/png']);
 const waiting=grounded.asked.find(([sql])=>sql.startsWith('insert into public.plan_board_file_writes'));
 assert.deepEqual(waiting?.[1],[company,image,copiedFile]);
});

test('every answer of the Add-on refuses to be framed by another site: a page, the API, its files and the missing page (#1954)',async()=>{
 for(const [path,headers,status] of [['/',gate(),200],['/api/me',gate(),200],['/styles/base.css',gate(),200],['/',{},404],[`/b/${plan.id}`,{},404]]) {
  const answer=await ask(path,headers);
  assert.equal(answer.status,status,path);
  assert.equal(answer.headers.get('content-security-policy'),"frame-ancestors 'self'",path);
  assert.equal(answer.headers.get('x-frame-options'),'SAMEORIGIN',path);
 }
});

test('Create new board offers library photos only while the install\'s photo key is set, and only to whoever makes boards; Create Workspace only to the install owner (#2458)',async()=>{
 const {homePage}=await import('../addons/plan-board/pages.mjs');
 const at={prefix:'/c/pq-learning/plan/addon',role:'contributor',person,company,companyName:'PQ Learning',photos:false,makesCompanies:false};
 assert.match(homePage(at,[]),/id="create-board" data-photos="false"/);
 assert.match(homePage({...at,photos:true},[]),/id="create-board" data-photos="true"/);
 // A Viewer makes no board, so is offered neither the popover nor its photos.
 const viewing=homePage({...at,role:'viewer',photos:true},[]);
 assert.doesNotMatch(viewing,/data-photos="true"/);
 assert.doesNotMatch(viewing,/id="create-board"/);
 assert.doesNotMatch(homePage(at,[]),/id="create-workspace"/);
 assert.match(homePage({...at,role:'owner',makesCompanies:true},[]),/id="create-workspace"[^]*gtmworks company add/);
});

test('Create is offered to whoever makes boards alone: nothing in its menu makes one for a Viewer',async()=>{
 for(const [role,offered] of [['viewer',false],['contributor',true],['owner',true]]) {
  const html=await (await ask('/',gate({'x-gtmworks-role':role}))).text();
  assert.equal(/ id="tb-create"/.test(html),offered,role);
 }
});

test('the Create board address opened as a page leads to the boards with the form open, not to the form alone; the page that draws the form over itself still gets it',async()=>{
 const maker=gate({'x-gtmworks-role':'contributor'}), opens={accept:'text/html,application/xhtml+xml'};
 for(const headers of [opens,{'sec-fetch-dest':'iframe'}]) {
  const typed=await fetch(`http://127.0.0.1:${port}/create-board`,{headers:{...maker,...headers},redirect:'manual'});
  assert.equal(typed.status,303);
  assert.equal(typed.headers.get('location'),'/c/pq-learning/plan/addon/#board-name');
 }
 const drawn=await ask('/create-board',maker);
 assert.equal(drawn.status,200);
 assert.match(await drawn.text(),/id="create-board"/);
 assert.equal((await ask('/create-board',{...gate(),...opens})).status,404);
});

// #4184: Guests, Reported content and Import opened without the navigation that led to them, with one link back.
test('Guests, Reported content and Import keep the boards\' navigation, each marked in it, with the install owner\'s Create Workspace',async()=>{
 const {guestsPage,homePage,importPage}=await import('../addons/plan-board/pages.mjs');
 const {abuseReportsPage}=await import('../addons/plan-board/abuse-reports-page.mjs');
 const at={prefix:'/c/pq-learning/plan/addon',role:'owner',person,company,companyName:'PQ Learning',photos:false,makesCompanies:true};
 const links=page=>[...(/<aside class="hm-side">[^]*?<\/aside>/.exec(page)?.[0]??'').matchAll(/<a href="([^"]*)"/g)].map(found=>found[1]);
 const home=links(homePage(at,[]));
 assert.ok(home.length>8,'Home has its navigation');
 for(const [where,page] of Object.entries({guests:guestsPage(at,[]),'abuse-reports':abuseReportsPage(at,{reports:[]}),import:importPage(at)})) {
  assert.deepEqual(links(page),home,where);
  assert.deepEqual([...page.matchAll(/<a href="([^"]*)" aria-current="page"/g)].map(found=>found[1]),[where]);
  assert.match(page,/id="create-workspace"/,where);
 }
});

// #3420: the Plan board's Personal Settings pages, the Drawer, the Planner and the split screen left it. An old address
// of one leads to gtmworks's Settings (Your profile or Your account) or to the board's Home, never to an error; the
// person's cards and activity stay.
test('a page that left the Plan board leads to gtmworks\'s Settings or the board\'s Home, and Your cards and Your activity stay (#3420)',async()=>{
 const expected={profile:'/c/pq-learning/settings?section=profile',settings:'/c/pq-learning/settings?section=account',apps:'/c/pq-learning/settings?section=account',
  ai:'/c/pq-learning/settings?section=account',labs:'/c/pq-learning/settings?section=account',help:'/c/pq-learning/settings?section=account',
  privacy:'/c/pq-learning/settings?section=account',account:'/c/pq-learning/settings?section=account',switch:'/c/pq-learning/settings?section=account',
  drawer:'/c/pq-learning/plan',planner:'/c/pq-learning/plan',inbox:'/c/pq-learning/plan',split:'/c/pq-learning/plan'};
 for(const [page,to] of Object.entries(expected)) {
  const answer=await fetch(`http://127.0.0.1:${port}/${page}`,{headers:gate({'x-gtmworks-role':'contributor'}),redirect:'manual'});
  assert.deepEqual([answer.status,answer.headers.get('location')],[303,to],page);
 }
 for(const page of ['cards','activity']) {
  const answer=await ask(`/${page}`,gate({'x-gtmworks-role':'contributor'}));
  assert.equal(answer.status,200,page);
  const html=await answer.text();
  assert.match(html,/id="mine-body"/,page);
  // The frame's sidebar has the person's own pages alone: none of the pages that left.
  for(const gone of Object.keys(expected)) assert.doesNotMatch(html,new RegExp(`id="nav-${gone}"`),`${page} ${gone}`);
 }
 // An address that is no page and was none is still the missing page.
 assert.equal((await ask('/nothing',gate({'x-gtmworks-role':'contributor'}))).status,404);
});

test('a Guest, who has no Settings of gtmworks\'s, is led from every page that left the Plan board to its Home (#3420)',async()=>{
 for(const page of ['profile','settings','account','drawer','planner']) {
  const answer=await fetch(`http://127.0.0.1:${port}/${page}`,{headers:gate({'x-gtmworks-role':'guest'}),redirect:'manual'});
  assert.deepEqual([answer.status,answer.headers.get('location')],[303,'/c/pq-learning/plan'],page);
 }
});

test('a 201 names what it made in a header before its body, a copied board by its id and an import by its board, and no other answer does (#3618)',async()=>{
 const source='70000000-0000-4000-8000-0000000000c1', copied='70000000-0000-4000-8000-0000000000c2', imported='70000000-0000-4000-8000-0000000000c3';
 const making={...store,copyBoard:async()=>({id:copied,name:'Mine'}),importBoard:async()=>({board:imported,guests:[]}),calendarLink:async()=>({link:null})};
 const server=planBoardServer({key,store:making});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const at=`http://127.0.0.1:${server.address().port}/api`;
 try {
  const post=(path,body)=>fetch(`${at}/${path}`,{method:'POST',headers:gate({'x-gtmworks-role':'owner','content-type':'application/json'}),body:JSON.stringify(body)});
  const copy=await post(`boards/${source}/copy`,{name:'Mine'});
  assert.equal(copy.status,201);
  assert.equal(copy.headers.get('x-plan-board-made'),copied,'the copy, by its id');
  const importing=await post('imports',{exported:{},matches:{},name:'Plan'});
  assert.equal(importing.status,201);
  assert.equal(importing.headers.get('x-plan-board-made'),imported,'the import, by its board');
  const reading=await fetch(`${at}/boards/${source}/calendar`,{headers:gate({'x-gtmworks-role':'owner'})});
  assert.equal(reading.status,200);
  assert.equal(reading.headers.get('x-plan-board-made'),null,'a read names nothing');
 } finally { server.closeAllConnections(); server.close(); }
});
