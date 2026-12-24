import { WebSocketServer } from 'ws';
import { companyEngine } from './engine/handle.mjs';
import { permission } from './route-permissions.mjs';
import { sessionEnded } from './cookie-session.mjs';
import { socketPerson, signedOut } from './socket-person.mjs';
import { isUuid } from './uuid.mjs';
import { boardSlugOf } from './board-slug.mjs';
import { holds, movedAway, movedCode } from './holding.mjs';

// The board's live changes (#840, spec #831): an open board follows its Company's Engine's Kanban event stream, which
// gtmworks's own web server relays at /api/board/events as it carries the Screen's stream (ADR 0060). The browser never
// reaches the Engine (ADR 0011): the web server takes the upgrade (scripts/web-server.mjs, lib/web-upgrades.mjs), checks
// the person as the board's own read does (any Member, a Viewer included), and follows the Engine's stream through the
// Engine handle (lib/engine/board.mjs followBoard), one stream for every open board of the Company, kept while one is open.
//
// Every frame to the browser is gtmworks's own small JSON: {stream:'open'} once the Engine's stream is followed (and when
// it is followed again after a break), {stream:'down'} while it is not, and {changed:[card ids]} for each change the
// Engine reports. The browser reads the board, or its open Card, again through its own routes, which decide what the
// person sees of it; no frame holds an event's payload, a profile, the Engine's address, its ticket or its key.
//
// `since` goes with {stream:'open'} (#4510): the moment, by this server's clock, from which a read of the board holds every
// change that came before this board was joined: when the Engine's stream was open, or its last change where that is later.
// A page whose read began after it reads nothing again, where every page read its board twice. The Engine's stream is kept
// `linger` milliseconds after the last board left, so the page a person opens next finds it open.
//
// A stream of the Engine's that ends, or does not open, is followed again after a pause, longer each time, while a board
// of the Company is open; the boards meanwhile read again on their slow timer. A frame of the browser's is ignored.
//
// Whether the person is still a Member is asked again before a change is sent to them, at most once in `fresh`
// milliseconds, and every `recheck` milliseconds while no change comes: one whose membership ended is closed with 4404
// before the change reaches them, and one whose session ran out with 4401, after which the page reads the board again
// (which refreshes it) and opens another socket.
export const boardStreamPath='/api/board/events';
const closeCodes={signedOut,notFound:4404,unreachable:4503};
const heartbeat=15000;
const recheckEvery=60000;
const freshFor=2000;
const againAfter=[1000,2000,5000,10000,30000];
const lingerFor=30000;
// The Engine starts at the end of its board's changes a moment after the socket opened, so a read that began in that moment
// may miss what the stream misses too.
const startsWithin=1000;
// One Company's relays at once (#2162) that are followed without asking: a board slug is a person's to choose, and a stream
// per made-up slug would let one Member hold one upstream socket each. Past this, a board is followed only when the Engine
// says the Company has it, and one it has not says the stream is down. Every page follows every board of the Company
// (app/board-read.ts), so a Company of more boards than this had some no page was ever told a change of.
const mostRelays=16;

/** @typedef {{company:string,board:string,person:string,[field:string]:unknown}} Seat */
/** @typedef {'member'|'none'|'signedOut'|null} Standing */
/** @typedef {{admit:(request:import('node:http').IncomingMessage,query:URLSearchParams)=>Promise<Seat|{refused:number}>,access:(at:any)=>Promise<Standing>}} People */

/** @type {People} */
export const signedInPeople={
 async admit(request,query) {
  const company=query.get('company')??'';
  const named=query.get('board');
  const board=named===null||named===''?'default':boardSlugOf(named);
  if(!isUuid(company)||!board) return {refused:400};
  const signedIn=await socketPerson(request);
  if('refused' in signedIn) return signedIn;
  const may=await permission(signedIn.db,'viewer',company,signedIn.person);
  if(may!=='allowed') return {refused:may==='failed'?closeCodes.unreachable:closeCodes.notFound};
  return {...signedIn,company,board};
 },
 // Still a Member now (member), no longer (none), their token ran out or they signed out elsewhere (signedOut), or null when the database did not
 // answer, which changes nothing until the next check.
 async access(at) {
  if(Date.now()>=at.expiresAt||await sessionEnded(at.db,at.person)) return 'signedOut';
  const may=await permission(at.db,'viewer',at.company,at.person);
  return may==='allowed'?'member':may==='refused'?'none':null;
 },
};

/** @typedef {{send:(message:object)=>void,changed:(cards:string[])=>void,left:()=>boolean}} Board */

/** Whether the Company's Engine has this board, not archived; null when it does not say. @param {string} company @param {string} board */
async function hasBoard(company,board) {
 const engine=await companyEngine(company); const listed=await engine?.boards.list();
 return listed?.boards?listed.boards.some(one=>one.slug===board&&!one.archived):null;
}

/** @param {{people?:People,fresh?:number,recheck?:number,again?:number[],linger?:number,most?:number}} [options] */
export function boardStreams({people=signedInPeople,fresh=freshFor,recheck=recheckEvery,again=againAfter,linger=lingerFor,most=mostRelays}={}) {
 const sockets=new WebSocketServer({noServer:true,maxPayload:4096});
 /** @type {Map<string,{company:string,board:string,boards:Set<Board>,state:'opening'|'open'|'down',stream:{close:()=>void}|null,timer?:ReturnType<typeof setTimeout>,tries:number,since:number}>} */
 const relays=new Map();
 const relayKey=(/** @type {string} */ company,/** @type {string} */ board)=>`${company}\n${board}`;

 const said=(/** @type {{state:string,since:number}} */ relay)=>relay.state==='open'?{stream:'open',since:relay.since}:{stream:relay.state};
 // A follow no board is on any more, let go.
 const drop=(/** @type {string} */ key)=>{ const relay=relays.get(key); if(!relay||relay.boards.size) return; relays.delete(key); clearTimeout(relay.timer); relay.stream?.close(); };

 // The Company's one follow of its Engine's stream for one board, opened by its first open board and ended after its last.
 /** @param {string} company @param {string} boardSlug @param {Board} board @param {boolean} [real] the Engine has said it has this board */
 const join=(company,boardSlug,board,real=false)=>{
  const key=relayKey(company,boardSlug);
  let relay=relays.get(key);
  if(relay) {
   if(!relay.boards.size) clearTimeout(relay.timer);
   relay.boards.add(board);
   if(relay.state!=='opening') board.send(said(relay));
   return;
  }
  const others=[...relays].filter(([,one])=>one.company===company);
  // One kept for nobody makes room for a board somebody opened.
  if(others.length>=most) { const idle=others.find(([,one])=>!one.boards.size); if(idle) { drop(idle[0]); others.pop(); } }
  if(others.length>=most&&!real) {
   void hasBoard(company,boardSlug).catch(()=>null).then(has=>{
    if(board.left()) return;
    if(has) { join(company,boardSlug,board,true); return; }
    board.send({stream:'down'});
    // An Engine that did not say is asked again, as a stream of its that did not open is.
    if(has===null) setTimeout(()=>{ if(!board.left()) join(company,boardSlug,board); },again[again.length-1]).unref();
   });
   return;
  }
  const own={company,board:boardSlug,boards:new Set([board]),state:/** @type {'opening'|'open'|'down'} */('opening'),stream:/** @type {{close:()=>void}|null} */(null),timer:undefined,tries:0,since:0};
  relays.set(key,own);
  const gone=()=>relays.get(key)!==own;
  const tell=(/** @type {'open'|'down'} */ state)=>{ if(own.state===state) return; own.state=state; for(const one of own.boards) one.send(said(own)); };
  const later=()=>{ if(gone()) return; own.timer=setTimeout(follow,again[Math.min(own.tries++,again.length-1)]); };
  async function follow() {
   if(gone()) return;
   const engine=await companyEngine(company,{board:boardSlug}).catch(()=>null);
   const followed=engine?await engine.board.follow({
    changed:cards=>{ own.since=Math.max(own.since,Date.now()); for(const one of own.boards) one.changed(cards); },
    ended:()=>{ if(own.stream!==followed) return; own.stream=null; if(!own.boards.size) { drop(key); return; } tell('down'); later(); },
   }).catch(()=>null):null;
   if(gone()) { followed?.close(); return; }
   if(!followed) { tell('down'); later(); return; }
   own.stream=followed; own.tries=0; own.since=Date.now()+startsWithin; tell('open');
  }
  void follow();
 };
 /** @param {string} company @param {string} boardSlug @param {Board} board */
 const leave=(company,boardSlug,board)=>{
  const key=relayKey(company,boardSlug);
  const relay=relays.get(key); if(!relay) return;
  relay.boards.delete(board);
  if(relay.boards.size) return;
  // One that is not open is let go at once, and so is one another process follows from here on (#4494).
  if(relay.state!=='open'||!linger||!holds()) { drop(key); return; }
  relay.timer=setTimeout(()=>drop(key),linger); relay.timer.unref?.();
  movedAway().addEventListener('abort',()=>drop(key),{once:true});
 };

 /** @param {import('ws').WebSocket} browser @param {Seat} at */
 const serve=(browser,at)=>{
  const send=(/** @type {object} */ message)=>{ if(browser.readyState===browser.OPEN) browser.send(JSON.stringify(message)); };
  let ended=false; let checkedAt=Date.now(); let working=Promise.resolve();
  // One thing at a time, in order: a change waits for the check before it.
  const serially=(/** @type {()=>Promise<void>} */ task)=>{ working=working.then(task).catch(()=>{}); };
  const check=async()=>{
   const standing=await people.access(at).catch(()=>null);
   if(standing==='none') browser.close(closeCodes.notFound,'not a member');
   else if(standing==='signedOut') browser.close(closeCodes.signedOut,'signed out');
   else if(standing==='member') checkedAt=Date.now();
   if(standing==='none'||standing==='signedOut') end();
  };
  /** @type {Board} */
  const board={send,left:()=>ended,changed:cards=>serially(async()=>{
   if(ended) return;
   if(Date.now()-checkedAt>=fresh) await check();
   if(!ended) send({changed:cards});
  })};
  // Another process holds from here on (#4494): the page opens its socket there, and this process follows the board no more.
  const moved=movedAway(); const away=()=>browser.close(movedCode,'moved'); moved.addEventListener('abort',away,{once:true});
  const end=()=>{ if(ended) return; ended=true; clearInterval(beat); clearInterval(rechecking); moved.removeEventListener('abort',away); leave(at.company,at.board,board); };
  browser.on('close',end);
  browser.on('error',end);
  let answered=true;
  browser.on('pong',()=>{ answered=true; });
  const beat=setInterval(()=>{ if(!answered) { browser.terminate(); return; } answered=false; browser.ping(); },heartbeat);
  const rechecking=setInterval(()=>serially(async()=>{ if(!ended&&Date.now()-checkedAt>=recheck) await check(); }),Math.min(recheck,heartbeat));
  join(at.company,at.board,board);
 };

 /** @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head @param {URLSearchParams} query */
 return async(request,socket,head,query)=>{
  socket.on('error',()=>{});
  /** @type {Seat|{refused:number}} */
  let at;
  try { at=await people.admit(request,query); } catch { at={refused:closeCodes.unreachable}; }
  if('refused' in at&&at.refused<1000) { socket.end(`HTTP/1.1 ${at.refused} ${at.refused===403?'Forbidden':'Bad Request'}\r\nConnection: close\r\n\r\n`); return; }
  sockets.handleUpgrade(request,socket,head,browser=>{
   if('refused' in at) { browser.close(at.refused,'refused'); return; }
   serve(browser,at);
  });
 };
}
