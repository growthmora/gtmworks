import { createHash } from 'node:crypto';
import { adminsAlone, cameThroughGate, guest, uuid, visitor } from './contract.mjs';
import { frameReader } from './frames.mjs';
import { pageNamed } from './routes/requests.mjs';
import { version } from './pages.mjs';
import { voterShown } from './store/activity.mjs';

// The board's live socket (#1369, #1701).
/** @typedef {import('./routes/requests.mjs').BoardStore} BoardStore */
/** @typedef {import('./store/frame.mjs').Change} Change */
/**
 * The board's live socket on the Add-on's server, for what came through gtmworks's gate with the install's key.
 * @param {import('node:http').Server} server @param {{key:string,store:Pick<BoardStore,'boards'|'board'|'make'>&Partial<BoardStore>}} options
 */
export function liveSocket(server,{key,store}) {
 // The board's live socket, /live?board=<id>&page=<the page's name>: open while gtmworks's gate lets it be (it closes it
 // when the person's Role, membership or session ends). It says hello, then carries every change anyone makes to the
 // board, each once it is written and in the board's activity (db.mjs `watch`, #1369): its activity entry, whether it
 // came from this same page, and where the neighbours the store spread out stand now. Its hello says the board's newest
 // change once it watched it (`lastChange`, #3081): a page reads the board beside its socket, and reads it again only
 // when what it read is older than that, so it holds the board up to a change and takes every later one from here. /live alone, with no board, says hello and then carries the person's
 // notifications (#1377), for the bell every page of theirs shows.
 // A WebSocket of the RFC 6455 shape, written here so the Add-on's image needs nothing beyond Node.
 /** @param {number} opcode @param {Buffer} payload */
 function frame(opcode,payload) {
  const length=payload.length;
  const head=length<126?Buffer.from([0x80|opcode,length]):length<65536?Buffer.from([0x80|opcode,126,length>>8,length&255]):Buffer.concat([Buffer.from([0x80|opcode,127]),(()=>{ const size=Buffer.alloc(8); size.writeBigUInt64BE(BigInt(length)); return size; })()]);
  return Buffer.concat([head,payload]);
 }
 const largestFrame=64*1024;
 // Changes that may narrow who reads a board or what they may do on it (its Admins alone are told of what adminsAlone names).
 // A board closed, reopened, deleted or its settings changed (#1381) may change what anyone may do on it too.
 const narrowing=new Set(['board.visibility','member.role','member.removed','member.left','board.setting','board.closed','board.reopened','board.deleted']);
 // A person put on the board has a new role on it too (#5189): their own sockets are closed alike, and nobody else's.
 const joining=new Set(['member.added','member.joined']);
 // A page that stopped reading is closed once this much waits for it, so it holds no more of the Add-on's memory; the
 // page opens another socket and reads the board again.
 const largestBehind=1024*1024;
 // A beat every few seconds, so a page whose connection went silent knows it and opens another.
 const beatEvery=15000;
 /** @param {import('node:stream').Duplex} socket @param {number} status */
 const refuse=(socket,status)=>{ socket.end(`HTTP/1.1 ${status} ${status===404?'Not Found':'Service Unavailable'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); };
 server.on('upgrade',(request,socket)=>{
  socket.on('error',()=>{});
  // An upgraded socket is half-open once its peer stops sending: when gtmworks's gate closes it, this side closes too.
  socket.on('end',()=>socket.end());
  const at=cameThroughGate(request.headers,key);
  const asked=new URL(request.url??'/','http://plan-board');
  const offered=request.headers['sec-websocket-key'];
  // A visitor reads a public board without its socket: what they see is the board as it was when they opened it.
  if(!at||at.role===visitor||asked.pathname!=='/live'||typeof offered!=='string'||String(request.headers.upgrade).toLowerCase()!=='websocket') return refuse(socket,404);
  const boardAsked=asked.searchParams.get('board'), ownPage=pageNamed(asked.searchParams.get('page'));
  void (async()=>{
   // A board's socket opens for a board of the person's Company that they read (#1370) alone.
   const by={person:at.person,company:at.company,role:at.role,onSince:at.onSince};
   // A Guest is settled on their boards before a socket opens, as before a page is answered.
   if(at.role===guest&&store.arrived) await store.arrived(by);
   if(boardAsked!==null&&!uuid.test(boardAsked)) return refuse(socket,404);
   // A board's socket watches before it reads the board (#1770): a change committed before the watch is in the read, and
   // one after it is held until the read is in, so a role changed while it reads is never missed. A board the person may
   // not read is watched only while it is read, and nothing held for it is sent.
   /** @type {Change[]|null} Changes that came while the board was read; null once the hello is sent. */
   let held=[];
   /** @type {(change:Change)=>void} */
   let carry=()=>{};
   const watching=boardAsked===null?()=>{}:/** @type {BoardStore} */(store).watch(boardAsked,{
    change:change=>{ if(held) held.push(change); else carry(change); },
    // A change that may have been missed (a commit whose answer was lost) closes the socket, so its page reads the board again.
    lost:()=>socket.destroy(),
    // A card a mirror on this board shows was changed (#1379): the page reads the board again, which shows it as it is
    // now to whoever may see it. One before the hello may be missing from the board the page read beside the socket: a
    // board that shows a mirror is read once more when the hello comes (public/page/board.js heardFrom, #3081).
    mirror:()=>{ if(!held) send({kind:'mirror'}); },
    // The page's name, which the store does not read: the test stack's disorder has the page that wrote read again (disorder.mjs).
    page:ownPage,
   });
   // Unwatched once, whichever comes first: the socket closing (even while the board is read) or the read refusing it.
   let watched=true;
   const unwatch=()=>{ if(watched) { watched=false; watching(); } };
   socket.once('close',unwatch);
   let board, lastChange;
   try {
    board=boardAsked===null?null:await store.board(by,boardAsked);
    // The board's newest change, read once it is watched (#3081): every later one comes on this socket, so a page that
    // read the board beside it, up to that change or a later one, misses none; one that read less reads it again.
    if(board?.reads&&store.lastChange) lastChange=await store.lastChange(by,board.id);
   } catch(error) { unwatch(); throw error; }
   if(boardAsked!==null&&!board?.reads||socket.destroyed) { unwatch(); return socket.destroyed?undefined:refuse(socket,404); }
   const accept=createHash('sha1').update(`${offered}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
   socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
   // A socket that is behind, and would fall more than `largestBehind` behind, is closed: its page opens another and
   // reads the board. One with nothing queued takes a frame whatever its size (#1664): it is not behind, and a change
   // larger than the limit would otherwise close every page of the board.
   const send=(/** @type {unknown} */ message)=>{
    if(socket.destroyed||socket.writableEnded) return;
    const framed=frame(1,Buffer.from(JSON.stringify(message)));
    if(socket.writableLength>0&&socket.writableLength+framed.length>largestBehind) { socket.destroy(); return; }
    socket.write(framed);
   };
   // The board's invite link and its requests to join are its Admins' alone (#1370), so is each change of them. A change
   // that may narrow who reads the board, or what they may do on it, closes the socket once it is sent: the page opens
   // another, and is let in, and told its role, as it is now.
   const close=()=>{ if(!socket.destroyed) socket.end(frame(8,Buffer.from([0x03,0xe8]))); };
   // With Hide votes on (#2449), a vote names its voter to that voter alone (#3074): the board's settings are those read
   // at the hello, as a change of them closes the socket (`narrowing`) and the page opens another, read anew.
   carry=({entry,page,spreadOut})=>{
    if(adminsAlone.includes(entry.kind)&&board?.role!=='admin') return;
    send({kind:'change',id:entry.id,own:Boolean(ownPage)&&page===ownPage,entry:voterShown(entry,board?.settings,by.person),...(spreadOut?{spreadOut}:{})});
    if(narrowing.has(entry.kind)||joining.has(entry.kind)&&entry.after?.person===by.person) close();
   };
   // /live alone carries the person's notifications (#1377), each once it is committed, to their page's bell; it beats too.
   const unnotice=!board&&store.noticed?store.noticed(by,({company:_,person:__,...notification})=>send({kind:'notification',notification})):()=>{};
   const beat=board||store.noticed?setInterval(()=>send({kind:'beat'}),beatEvery):null;
   socket.once('close',()=>{ unwatch(); unnotice(); if(beat) clearInterval(beat); });
   // A board's hello says how often it beats, so the page knows how long a silence means the connection is gone.
   // It says the person's role on the board too, for a page drawn for another to stop offering what they may not do.
   // Both hellos say the Add-on's version (#3074, #3505): a page drawn by another offers a non-blocking Refresh choice
   // while the hello names a later version, and withdraws it on rollback, never reloading itself.
   send(board?{kind:'hello',role:at.role,boardRole:board.role,beat:beatEvery,version,...(lastChange===undefined?{}:{lastChange})}:{kind:'hello',role:at.role,version,...(store.noticed?{beat:beatEvery}:{})});
   // What was held while the board was read: one that may narrow what the person may do closes the socket after the hello,
   // as the role read may be one they no longer have (the page opens another and is told its role as it is now); the others
   // are sent, filtered by the role read, and every later change as it comes.
   const came=held??[];
   held=null;
   if(came.some(change=>narrowing.has(change.entry.kind))) close();
   else for(const change of came) carry(change);
   // The browser's frames (addons/plan-board/frames.mjs): a close is answered and ends the socket, a ping is answered;
   // nothing else is read. A frame larger than `largestFrame` closes the socket with 1009 (too big).
   const reader=frameReader(largestFrame);
   socket.on('data',chunk=>{
    const {frames,tooBig}=reader.read(chunk);
    for(const {opcode,payload} of frames) {
     if(opcode===8) { socket.removeAllListeners('data'); socket.end(frame(8,payload.subarray(0,2))); return; }
     if(opcode===9&&socket.writableLength<=largestBehind) socket.write(frame(10,payload));
    }
    if(tooBig) { socket.removeAllListeners('data'); socket.end(frame(8,Buffer.from([0x03,0xf1]))); }
   });
  })().catch(error=>{ console.error(error); if(!socket.destroyed) refuse(socket,503); });
 });
}
