import { createHash, randomUUID } from 'node:crypto';
import { bodyLimit, engineSocket, managementAddress } from '../transport.mjs';
import { asHolder, begins, holds } from '../../holding.mjs';
import { held } from '../../open-turns.mjs';
import { textOf } from './chats.mjs';
import { ended, heard } from './events.mjs';
import { answeredMethods, asked } from './requests.mjs';
import { attachAgain } from './resume.mjs';
import { letGo } from './send.mjs';
import { backgroundDone, backgroundsLost, sideDone } from './side.mjs';
import { subagentsLost, subagentWorking } from './subagents.mjs';
import { forgetWatches } from './watch.mjs';

// The socket every concern of a Turn shares (#1473, #1753): one JSON-RPC socket to each Engine's management listener,
// opened by the first act and kept open, its calls and their answers, the frames it takes and where each goes, and
// opening it again after a drop.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// shortcut: a socket that drops with no Turn open is opened again by the next act, not at once; an Engine is held from
// this process's start only where a Turn ran on it (ADR 0046 item 2 asks for one at all times).

export const callTime=15000;
const reconnectMost=15000;
// Tries to open a dropped socket again before the Turns it followed are told as ended: about a minute.
const triesMost=8;
// What a socket is known by: its Engine's address and a digest of its key, never the key, so two processes of gtmworks name
// one Engine alike (#4494, handover.mjs).
export const linkKey=connection=>`${managementAddress(connection)} ${createHash('sha256').update(String(connection.key)).digest('hex').slice(0,16)}`;

// One socket to one Engine, opened when an act first needs it and kept open: a drop opens it again after a short wait
// while a Conversation of it has a Turn open, and the next act opens it otherwise.
export function linkOf(connection) {
 const key=linkKey(connection);
 let link=held.links.get(key);
 if(!link) {
  link={key,connection:{address:connection.address,key:connection.key,managementAddress:connection.managementAddress},socket:null,ready:null,calls:new Map(),next:1,byLive:new Map(),failures:0,timer:null,catalogue:randomUUID(),catalogueWaits:new Set()};
  held.links.set(key,link);
 }
 return link;
}

// The Engine's Skills or commands changed, which it tells every socket (`skills.changed`), or this socket was away and may
// have missed it: the catalogue read before is another one (`link.catalogue`), and who waits for that reads it again
// (commandsMoved, commands.mjs, #5068).
function catalogueMoved(link) { link.catalogue=randomUUID(); for(const wake of [...link.catalogueWaits]) wake(); }

/** The socket of a link, opened and answering requests. @returns {Promise<boolean>} */
export function ready(link) {
 if(link.ready) return link.ready;
 link.ready=new Promise(resolve=>{
  let socket;
  try { socket=engineSocket(link.connection,{path:'/api/ws',search:{token:link.connection.key}}); } catch { link.ready=null; resolve(false); retry(link); return; }
  link.socket=socket;
  let opened=false;
  // Closed once (#1687): Node's WebSocket errs again when close() is called on a socket that has erred, and an error
  // listener that closes would call it without end.
  let shut=false;
  const closeOnce=()=>{ if(shut) return; shut=true; try { socket.close(); } catch { /* closed */ } };
  const late=setTimeout(()=>{ if(!opened) closeOnce(); },callTime);
  socket.addEventListener('message',event=>{
   if(typeof event.data!=='string') return;
   // The drop is said, its length and never its text (#5442), and the call it answered fails at once as `TooLong` (#5444).
   if(event.data.length>bodyLimit) { console.error(JSON.stringify({event:'engine_frame_dropped',length:event.data.length,limit:bodyLimit})); tooLong(link,event.data); return; }
   let frame; try { frame=JSON.parse(event.data); } catch { return; }
   if(!opened) {
    if(frame?.method!=='event'||frame.params?.type!=='gateway.ready') return;
    opened=true; clearTimeout(late);
    // The Engine process's numbering of events: a session bound under another one was the process before a restart.
    const epoch=frame.params?.payload?.replay_epoch;
    link.epoch=typeof epoch==='string'&&epoch?epoch:null;
    // The Engine's requests (an approval, a clarify) come to this socket from here on.
    // A Turn that could not be resumed and played back closes the socket, so the next try (and the limit on tries)
    // follows it; the tries start again only once every Turn this process follows is back.
    void call(link,'client.capabilities',{server_requests:true}).then(()=>{ resolve(true); void attachAgain(link).then(back=>{ if(back) link.failures=0; else closeOnce(); }); },()=>{ closeOnce(); });
    return;
   }
   take(link,frame);
  });
  const closed=()=>{
   clearTimeout(late);
   if(link.socket!==socket) return;
   link.socket=null; link.ready=null;
   for(const waiting of link.calls.values()) waiting.reject(new Error('socket closed'));
   link.calls.clear();
   // What was attached beforehand on the socket that closed is attached no more (#5444): a takeover resumes it on the next one.
   link.warm?.clear();
   for(const chat of link.byLive.values()) chat.attached=false;
   catalogueMoved(link);
   // A /bg's end comes on the session that asked it, and a socket that closed still receives it after a resume (probe
   // 17.35 to 17.39): the session stays followed, and the end is heard on the socket opened again. Only a session that
   // cannot be resumed ends its tasks not known (`retry` below).
   resolve(false);
   retry(link);
  };
  socket.addEventListener('close',closed);
  // A socket the Engine refused (its upgrade answered 401) never opened: it is not closed, only let go, once; one that
  // opened and then erred is closed once.
  socket.addEventListener('error',()=>{ if(socket.readyState===WebSocket.OPEN) closeOnce(); closed(); });
 });
 return link.ready;
}

// A Turn the Engine runs on goes on without this socket (section 8 of the probe): the socket opens again to follow it,
// sooner first. An Engine that does not answer for about a minute ends the Turns this process followed on it, as failed:
// their pages stop waiting and read the session, which holds what the Turn did.
// A Conversation whose Turns this process follows: one open, a message waiting for its Turn, a session whose resume
// after the Engine's restart has not yet been played back (`recovering`), whose Turn the Engine may run again, or one
// whose ended Turn has not yet said which model served it (`settling`).
export const following=chat=>!!(chat.turn||chat.waiting.length||chat.recovering||chat.settling||chat.backgrounds?.size);
function retry(link) {
 // A session whose Turn ended but has not yet said which model served it (`settling`) is attached again for that too.
 const open=[...link.byLive.values()].filter(chat=>following(chat)||subagentWorking(chat));
 if(!open.length||link.timer) return;
 if(link.failures>=triesMost) {
  link.failures=0;
  for(const chat of open) {
   // A message sent whose Turn had not begun is told as ended too, before the Turn open: a page may follow it by its name.
   // The Engine never answered for a minute, so whether it holds each waiting message is uncertain: it ends lost, and the
   // page offers to send it again only after a read finds no row of it (#1940, CodeRabbit on #2033).
   chat.recovering=false;
   letGo(chat,'failed',Infinity,'lost');
   if(chat.turn) ended(chat,'failed');
   subagentsLost(chat);
   // A /bg's task whose end this process can no longer hear: not done, its end not known (#1757).
   backgroundsLost(chat);
   chat.settling=null;
  }
  return;
 }
 const wait=Math.min(500*2**link.failures++,reconnectMost);
 link.timer=setTimeout(()=>{ link.timer=null; void ready(link); },wait);
 link.timer.unref?.();
}

// The methods a process that only follows may call (#4494, lib/holding.mjs): they read, attach this socket to a session, or
// act on no session. Every other method acts, and only the process that holds calls it; a method left out here is an act.
const readMethods=new Set(['client.capabilities','session.active_list','session.resume','session.events.since','session.usage','session.context_breakdown',
 'session.control.read','process.list','subagent.list','commands.catalog','complete.slash','config.get','toolsets.list','projects.list','projects.tree','projects.get','llm.oneshot']);

/** One call on the link's socket and its answer. `late`, for an answer that comes after `wait`: it is handed that answer
 * if it comes within `late.wait` more, and null if it does not. @returns {Promise<any>} */
export function call(link,method,params,wait=callTime,late=/** @type {{wait:number,take:(answer:any)=>void}|null} */(null)) {
 const socket=link.socket;
 if(!socket||socket.readyState!==1) return Promise.reject(new NotSent('socket closed'));
 const act=!readMethods.has(method);
 if(act&&!holds()) return Promise.reject(new NotSent('another process holds the Turns'));
 const id=link.next++;
 const answered=act?begins():null;
 const answer=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{
   link.calls.delete(id); reject(new TimedOut('timed out'));
   if(!late) return;
   const gone=setTimeout(()=>{ link.calls.delete(id); late.take(null); },late.wait); gone.unref?.();
   link.calls.set(id,{resolve:value=>{ clearTimeout(gone); late.take(value); },reject:()=>{ clearTimeout(gone); late.take(null); }});
  },wait);
  link.calls.set(id,{resolve:value=>{ clearTimeout(timer); resolve(value); },reject:error=>{ clearTimeout(timer); reject(error); }});
  socket.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));
 });
 // A takeover waits for the answer of an act on its way.
 if(answered) answer.then(answered,answered);
 return answer;
}
class RefusedCall extends Error { constructor(code,message) { super(message); this.code=code; } }
// A call sent and not answered in time: the Engine may yet do it.
class TimedOutCall extends Error {}
// A call never sent: the Engine did not see it.
class UnsentCall extends Error {}
// A call the Engine answered, its answer longer than gtmworks takes: what it asked is done.
class TooLongAnswer extends Error {}
// One class of each for the whole process, as the holder's state is one (lib/open-turns.mjs): a dev server bundles this
// module once per route, and a call one copy sent is answered on the socket another copy holds, so its refusal must be the
// class every copy checks (a session the Engine no longer has, 4007, is made again, never told as unreachable; #1511).
const failures=/** @type {{Refused:typeof RefusedCall,TimedOut:typeof TimedOutCall,NotSent:typeof UnsentCall,TooLong:typeof TooLongAnswer}} */((/** @type {any} */(globalThis))[Symbol.for('gtmworks.conversationTurnFailures')]??={Refused:RefusedCall,TimedOut:TimedOutCall,NotSent:UnsentCall,TooLong:TooLongAnswer});
export const Refused=failures.Refused;
export const TimedOut=failures.TimedOut;
export const NotSent=failures.NotSent;
export const TooLong=failures.TooLong;

// The Engine writes a frame's `jsonrpc` and `id` first (tui_gateway/server.py `_ok`), so the call a dropped answer was for is
// known by its opening alone. An answer that opens otherwise leaves its call to its own time limit.
function tooLong(link,text) {
 const id=Number(/^\{"jsonrpc": ?"2\.0", ?"id": ?(\d+),/.exec(text.slice(0,64))?.[1]);
 const waiting=link.calls.get(id); link.calls.delete(id);
 waiting?.reject(new TooLong('answer too long'));
}

/** A request gtmworks does not answer, declined at once: the Engine's wait ends with no answer (server_requests.py).
 * @param {any} link @param {{id:string}} request */
export const decline=(link,request)=>asHolder(()=>{
 try { link.socket?.send(JSON.stringify({jsonrpc:'2.0',id:request.id,error:{code:-32601,message:'not answered by gtmworks'}})); } catch { /* closed */ }
});
// A frame from the Engine: the answer to a call, one of its own requests, or an event of a session.
function take(link,frame) {
 if(typeof frame?.id==='number'&&frame.method===undefined) {
  const waiting=link.calls.get(frame.id); link.calls.delete(frame.id);
  if(!waiting) return;
  if(frame.error&&typeof frame.error==='object') waiting.reject(new Refused(Number(frame.error.code),String(frame.error.message??'')));
  else waiting.resolve(frame.result??null);
  return;
 }
 if(typeof frame?.id==='string'&&typeof frame.method==='string') {
  const chat=link.byLive.get(String(frame.params?.session_id??''));
  if(answeredMethods.includes(frame.method)) { if(chat?.attached) { if(chat.buffer) chat.buffer.push({request:frame}); else asked(chat,frame); } return; }
  decline(link,frame);
  return;
 }
 if(frame?.method!=='event') return;
 const event=frame.params;
 // A side task's answer (/btw, /bg, #1502) comes on the session that asked it, whether or not a Turn is open there.
 // A /bg's end is the end of its Conversation's Turn (backgroundTurn): its answer is that session's, read there.
 if(event?.type==='background.complete') {
  const parent=link.byLive.get(String(event.session_id??''));
  // Held with the missed events while a resume is catching up, so an event before it is not read as already seen.
  if(parent?.buffer) { parent.buffer.push({...event,heardAt:Date.now()}); return; }
  // Taken as this process's, so a resume's playback of it is not asked for again.
  const seq=Number(event.seq);
  if(parent&&Number.isSafeInteger(seq)) { if(seq<=parent.seq) return; parent.seq=seq; }
  backgroundDone(link,textOf(event.payload?.task_id));
  return;
 }
 if(event?.type==='skills.changed') { catalogueMoved(link); return; }
 if(event?.type==='btw.complete') { sideDone(link,event.payload); return; }
 const chat=link.byLive.get(String(event?.session_id??''));
 if(!chat?.attached) return;
 // Held while the missed events are asked for, with when it was heard (#1549): it is live, so its start is known.
 if(chat.buffer) chat.buffer.push({...event,heardAt:Date.now()});
 else heard(chat,event);
}

/** Closes every socket and forgets every Conversation (tests). */
export function forgetTurns() {
 for(const chat of held.chats.values()) clearTimeout(chat.retry?.timer);
 for(const link of held.links.values()) { clearTimeout(link.timer); const socket=link.socket; link.socket=null; link.ready=null; try { socket?.close(); } catch { /* closed */ } }
 forgetWatches();
 held.links.clear(); held.chats.clear(); held.opening.clear(); held.of.clear();
}
