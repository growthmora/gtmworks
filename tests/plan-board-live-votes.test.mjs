import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { planBoardServer } from '../addons/plan-board/app.mjs';

// The board's live socket (addons/plan-board/live.mjs) with two people on one board (#3074): with Voting's Hide votes on, a
// vote's change names its voter to that voter alone, and says to the other that a vote was cast, with no person; with
// Hide votes off both read who voted. Both of a person's hellos, the board's and /live's, say the Add-on's version.
const key=randomBytes(32).toString('hex');
let port;
const company='10000000-0000-0000-0000-000000000001';
const voter='20000000-0000-0000-0000-000000000002', other='20000000-0000-0000-0000-000000000003';
const hidden={id:'70000000-0000-4000-8000-000000000001',name:'Hidden votes',madeAt:'2026-12-13T00:00:00.000Z',settings:{votesHidden:true}};
const shown={id:'70000000-0000-4000-8000-000000000002',name:'Shown votes',madeAt:'2026-12-13T00:00:00.000Z',settings:{votesHidden:false}};
const version=JSON.parse(readFileSync(new URL('../addons/plan-board/package.json',import.meta.url),'utf8')).version;
// Every socket watching a board (db.mjs `watch`), each handed the changes as the store hands them after a commit.
/** @type {Map<string,Set<{change:(change:unknown)=>void}>>} */
const watching=new Map();
const store={
 watch:(id,watcher)=>{ const all=watching.get(id)??new Set(); all.add(watcher); watching.set(id,all); return ()=>all.delete(watcher); },
 boards:async()=>[hidden,shown],
 board:async(_by,id)=>[hidden,shown].find(board=>board.id===id)?{...[hidden,shown].find(board=>board.id===id),visibility:'company',role:'member',member:true,reads:true}:null,
 make:async()=>{ throw new Error('no'); },
 noticed:()=>()=>{},
};
let addon;
const sockets=new Set();
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ for(const socket of sockets) socket.destroy(); addon?.closeAllConnections(); addon?.close(); });
const gate=person=>({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'contributor',
 'x-forwarded-prefix':'/c/rs-learning/plan/addon'});

/** The whole text frames in `bytes`, each parsed. */
function textFrames(bytes) {
 const said=[];
 let at=0;
 while(at+2<=bytes.length) {
  let length=bytes[at+1]&0x7f, head=2;
  if(length===126) { if(at+4>bytes.length) break; length=bytes.readUInt16BE(at+2); head=4; }
  if(at+head+length>bytes.length) break;
  if((bytes[at]&0x0f)===1) said.push(JSON.parse(bytes.subarray(at+head,at+head+length).toString('utf8')));
  at+=head+length;
 }
 return said;
}
/** A person's socket, /live or a board's, once it said hello: its frames so far, kept as more come. */
function opened(person,path) {
 return new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate(person)}});
  asked.on('upgrade',(_answer,socket,early)=>{
   sockets.add(socket);
   const page={socket,got:early,frames:()=>textFrames(page.got)};
   socket.on('data',data=>{ page.got=Buffer.concat([page.got,data]); if(page.frames().length>=1) resolve(page); });
   if(page.frames().length>=1) resolve(page);
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
}
const until=async(holds,ms=5000)=>{ const end=Date.now()+ms; while(!holds()) { if(Date.now()>end) throw new Error('timed out'); await new Promise(resolve=>setTimeout(resolve,10)); } };
/** A vote's change as the store hands it (store/card-actions.mjs voteOn): its entry names the voter, twice. */
const vote=(board,id,kind)=>({entry:{id,kind,at:'2026-12-13T00:00:00.000Z',list:'l',card:'c',before:kind==='card.unvoted'?{person:voter}:null,
 after:kind==='card.voted'?{person:voter}:null,person:{id:voter,name:'Voter'},agent:null,rule:null,board:board.id},page:null});
const handed=(board,change)=>{ for(const watcher of watching.get(board.id)??[]) watcher.change(change); };

test('with Hide votes on, a vote\'s change on the board\'s socket names its voter to that voter alone, and says a vote was cast to the other, with no person (#3074)',{timeout:10000},async()=>{
 const mine=await opened(voter,`/live?board=${hidden.id}`), theirs=await opened(other,`/live?board=${hidden.id}`);
 handed(hidden,vote(hidden,11,'card.voted'));
 handed(hidden,vote(hidden,12,'card.unvoted'));
 await until(()=>mine.frames().length>=3&&theirs.frames().length>=3);
 const [,minePut,mineTook]=mine.frames(), [,theirsPut,theirsTook]=theirs.frames();
 // The voter reads their own vote as it was written.
 assert.deepEqual(minePut.entry.person,{id:voter,name:'Voter'});
 assert.deepEqual(minePut.entry.after,{person:voter});
 assert.deepEqual(mineTook.entry.before,{person:voter});
 // The other reads that a vote was cast on the card, and taken back, by nobody named.
 for(const [said,kind] of [[theirsPut,'card.voted'],[theirsTook,'card.unvoted']]) {
  assert.equal(said.entry.kind,kind);
  assert.equal(said.entry.card,'c');
  assert.equal(said.entry.person,null);
  assert.equal(said.entry.agent,null);
  assert.ok(!JSON.stringify(said).includes(voter),`the other's ${kind} names nobody`);
 }
 mine.socket.destroy(); theirs.socket.destroy();
});

test('with Hide votes off, a vote\'s change names its voter to everyone on the board (#3074)',{timeout:10000},async()=>{
 const mine=await opened(voter,`/live?board=${shown.id}`), theirs=await opened(other,`/live?board=${shown.id}`);
 handed(shown,vote(shown,21,'card.voted'));
 await until(()=>mine.frames().length>=2&&theirs.frames().length>=2);
 for(const page of [mine,theirs]) {
  assert.deepEqual(page.frames()[1].entry.person,{id:voter,name:'Voter'});
  assert.deepEqual(page.frames()[1].entry.after,{person:voter});
 }
 mine.socket.destroy(); theirs.socket.destroy();
});

test('both of a person\'s hellos, the board\'s and /live\'s, say the Add-on\'s version (#3074)',{timeout:10000},async()=>{
 const board=await opened(voter,`/live?board=${shown.id}`), bell=await opened(voter,'/live');
 assert.equal(board.frames()[0].kind,'hello');
 assert.equal(board.frames()[0].version,version);
 assert.equal(bell.frames()[0].kind,'hello');
 assert.equal(bell.frames()[0].version,version);
 board.socket.destroy(); bell.socket.destroy();
});

test('a person put on a board they have open has their socket closed, so the next says their new role, and nobody else\'s is (#5189)',{timeout:10000},async()=>{
 for(const kind of ['member.added','member.joined']) {
  const mine=await opened(voter,`/live?board=${shown.id}`), theirs=await opened(other,`/live?board=${shown.id}`);
  let closed=false;
  mine.socket.once('end',()=>{ closed=true; });
  handed(shown,{entry:{id:31,kind,at:'2026-12-25T00:00:00.000Z',list:null,card:null,person:{id:other,name:'Other'},agent:null,before:null,after:{person:voter,role:'member'}},page:null});
  await until(()=>closed);
  // They were told of the change first; the other, told of it too, goes on hearing the board.
  assert.equal(mine.frames()[1].entry.kind,kind);
  handed(shown,vote(shown,32,'card.voted'));
  await until(()=>theirs.frames().length>=3);
  mine.socket.destroy(); theirs.socket.destroy();
 }
});
