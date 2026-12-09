import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { planBoardServer } from '../addons/plan-board/app.mjs';

// The board's live socket (addons/plan-board/live.mjs) when a change is large (#1664): a page is closed only when it is
// behind. A frame is sent to a socket with nothing queued whatever its size, so one change over the 1 MiB limit (a large
// checklist copied, say) reaches every page; a page that stopped reading is still closed once 1 MiB waits for it.
const key=randomBytes(32).toString('hex');
// The port the OS hands the server (#2150), so files running at once never take each other's.
let port;
const person='20000000-0000-0000-0000-000000000004', company='10000000-0000-0000-0000-000000000001';
const board={id:'70000000-0000-4000-8000-000000000001',name:'Content plan',madeAt:'2026-12-05T00:00:00.000Z'};
// Who watches the board's changes (db.mjs `watch`), which the tests hand changes to as the store does after a commit.
const watching=new Map();
const store={
 watch:(id,watcher)=>{ watching.set(id,watcher); return ()=>watching.delete(id); },
 boards:async()=>[board],
 board:async(_by,id)=>id===board.id?{...board,visibility:'company',role:null,member:false,reads:true}:null,
 make:async()=>{ throw new Error('no'); },
};
let addon;
// Every page's socket, ended after the tests even when one fails before its own end: closeAllConnections() does not
// reach an upgraded socket, and the server's heartbeat would keep the process alive.
const sockets=new Set();
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ for(const socket of sockets) socket.destroy(); addon?.closeAllConnections(); addon?.close(); });
const gate={'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'contributor',
 'x-gtmworks-language':'en','x-gtmworks-theme':'device','x-forwarded-prefix':'/c/rs-learning/plan/addon'};

/** The whole text frames in `bytes` (the server's frames are unmasked, of any length), each parsed. */
function textFrames(bytes) {
 const said=[];
 let at=0;
 while(at+2<=bytes.length) {
  let length=bytes[at+1]&0x7f, head=2;
  if(length===126) { if(at+4>bytes.length) break; length=bytes.readUInt16BE(at+2); head=4; }
  else if(length===127) { if(at+10>bytes.length) break; length=Number(bytes.readBigUInt64BE(at+2)); head=10; }
  if(at+head+length>bytes.length) break;
  if((bytes[at]&0x0f)===1) said.push(JSON.parse(bytes.subarray(at+head,at+head+length).toString('utf8')));
  at+=head+length;
 }
 return said;
}
/** The board's socket opened, once it said hello: the page's side of it, and the frames it read so far. */
function opened() {
 return new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:`/live?board=${board.id}`,headers:{connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64'),...gate}});
  asked.on('upgrade',(_answer,socket,early)=>{
   sockets.add(socket);
   const page={socket,got:early,frames:()=>textFrames(page.got)};
   const read=()=>{ if(page.frames().length>=1) { socket.off('data',take); resolve(page); } };
   const take=data=>{ page.got=Buffer.concat([page.got,data]); read(); };
   socket.on('data',take);
   read();
  });
  asked.on('response',answer=>reject(new Error(`HTTP ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
}
/** A change of the board whose activity entry carries `size` characters, as a copied checklist's many items would. */
const change=(id,size)=>({entry:{id,kind:'checklist.added',at:'2026-12-07T00:00:00.000Z',list:'l',card:'c',before:null,
 after:{checklist:'k',name:'Copied',items:[{item:'i',name:'x'.repeat(size),position:1}]},person:{id:person,name:'Member'},board:board.id},page:null});
const until=async(holds,ms=5000)=>{ const end=Date.now()+ms; while(!holds()) { if(Date.now()>end) throw new Error('timed out'); await new Promise(resolve=>setTimeout(resolve,10)); } };

test('a change frame over 1 MiB sent to a socket with nothing queued reaches the page, and the socket stays open (#1664)',{timeout:15000},async()=>{
 const page=await opened();
 page.socket.on('data',data=>{ page.got=Buffer.concat([page.got,data]); });
 let closed=false;
 page.socket.on('close',()=>{ closed=true; });
 const large=1536*1024;
 watching.get(board.id).change(change(1,large));
 await until(()=>page.frames().length>=2);
 const [,said]=page.frames();
 assert.equal(said.kind,'change');
 assert.equal(said.id,1);
 assert.equal(said.entry.after.items[0].name.length,large);
 // Still open: the board is watched, and the next change reaches the page too.
 assert.ok(watching.has(board.id));
 watching.get(board.id).change(change(2,10));
 await until(()=>page.frames().length>=3);
 assert.equal(page.frames()[2].id,2);
 assert.equal(closed,false);
 page.socket.destroy();
 await until(()=>!watching.has(board.id));
});

test('a socket already behind by 1 MiB is still closed, and its board is watched no more (#1664)',{timeout:30000},async()=>{
 const page=await opened();
 // The page stops reading: what the Add-on sends waits in the socket's buffers, then in its own queue.
 page.socket.pause();
 let handed=0;
 while(watching.has(board.id)&&handed<200) {
  watching.get(board.id).change(change(++handed,512*1024));
  await new Promise(resolve=>setImmediate(resolve));
 }
 assert.ok(!watching.has(board.id),`closed after ${handed} changes of 512 KiB`);
 // More than one change went before it: the first is sent with nothing queued, and the socket is closed only once a
 // later one would leave more than 1 MiB waiting.
 assert.ok(handed>1);
 page.socket.destroy();
});
