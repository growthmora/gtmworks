import { bodyLimit, engineSocket } from '../transport.mjs';
import { held } from '../../open-turns.mjs';
import { keep, newChat } from './chats.mjs';
import { begin, ended, heard } from './events.mjs';

// A Team chat's watch (#2081, ADR 0041 items 4 and 8): while at least one Member has an Agent's Team chat open, this
// process holds one connection to gtmworks's plugin route inside that Agent's Engine (lib/engine/gtmworks-plugin/
// team_watch.py), which attaches to the Agent's Bot Chat as the Engine's own viewer and carries the session's frames here.
// The frames are read into the Conversation's own events (`heard`, events.mjs), so a Team chat's Turn is drawn from the same
// shapes a private Conversation's is, by the same reader (`turnLines`, lib/conversation-live.mjs); the chat is kept under
// its own key beside the Conversations (`teamChatKey`). Nobody's page opens the Engine's socket: a page reads this
// process's lines, one per Member, and the watch ends a moment after the last of them goes. With nobody on the chat no
// connection is held, and the Engine's own behaviour stands (a Turn runs; a question asked then is declined at once).
// The message itself is still a Run (lib/engine/bot-chat.mjs), whose delivery id names its writer; nothing here sends one.
// A Stop (#2082, ADR 0041 item 5) is the one act the watch carries: a call to the route's `interrupt` with the generation of the
// Turn the watch follows, never one a page names. The Run's own stop cannot end a Bot Chat's Turn.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// shortcut: a Turn already running when the watch attaches is read from the stream's start (`session.events.since`); when the
// Engine's stream no longer holds its start, the Steps before the attach are left to the session's own read after the
// reply. Upgrade when a Team chat Turn is seen to outlast the stream's ring.

/** How long a watch outlives its last reader, so a page that reads again between two Turns finds it still attached. */
export const watchGrace={ms:1500};
/** The longest wait between two tries of the route (ms). */
export const watchRetry={most:15000};
// Tries to attach again before a Turn the watch followed is told as ended: about a minute, as the socket holder's.
const triesMost=8;
const pluginRoute='/api/plugins/gtmworks/team-chat-watch';
/** How long a call to the route waits for its answer (ms). */
const callWait={ms:10000};
/** The code the Engine answers a Stop for a Turn that is no longer the one running (`stale_generation`). */
const staleCode=4009;

/** The key a Team chat is kept under beside the Conversations. @param {string} agent */
export const teamChatKey=agent=>`team-chat:${agent}`;

/** One watch per Team chat, kept where the holder keeps its state. */
const watches=()=>(held.watches??=new Map());

/** Whether a watch is attached or attaching for the Agent's Team chat now: false with nobody on the chat (tested).
 * @param {string} agent */
export const watchingTeamChat=agent=>watches().has(teamChatKey(agent));

/** The Engine's frame of a Bot Chat's session in the shape the socket's events have, which `heard` reads: the session
 * stream's `tool_call_id` is the socket's `tool_id`, its `tool.complete` carries the answer as text and `is_error`, and its
 * `message.complete` names its outcome rather than a status. A frame with no Step, word or end to draw is null.
 * @param {any} frame @returns {any|null} */
function eventOf(frame) {
 const payload=frame?.payload&&typeof frame.payload==='object'?frame.payload:{};
 const same={type:frame.type,seq:frame.seq};
 switch(frame?.type) {
 case 'message.start': case 'message.delta': case 'thinking.delta': case 'reasoning.delta': case 'reasoning.available': return {...same,payload};
 case 'tool.start': return {...same,payload:{...payload,tool_id:payload.tool_call_id}};
 case 'tool.complete': {
  // The answer is the tool's own JSON when it is, else its words; a failed call with no error in it is given one, so the
  // Step reads as failed (events.mjs reads `error` and `success: false`).
  let result=payload.result;
  if(typeof result==='string') { try { const parsed=JSON.parse(result); if(parsed&&typeof parsed==='object') result=parsed; } catch { /* its words */ } }
  if(payload.is_error===true&&!(result&&typeof result==='object'&&(typeof result.error==='string'&&result.error||result.success===false))) result={...(result&&typeof result==='object'?result:{}),error:typeof result==='string'&&result?result:'failed'};
  return {...same,payload:{...payload,tool_id:payload.tool_call_id,result}};
 }
 case 'message.complete': return {...same,payload:{...payload,status:payload.outcome==='cancelled'?'interrupted':payload.outcome==='failed'?'error':'complete'}};
 default: return null;
 }
}

/** The watch's connection to the plugin's route, opened now. A drop opens it again while a reader is on the chat.
 * @param {any} watch */
function attach(watch) {
 let socket;
 try { socket=engineSocket(watch.connection,{path:pluginRoute,search:{token:String(watch.connection.key),profile:String(watch.connection.profile)}}); }
 catch { reattach(watch); return; }
 watch.socket=socket;
 let shut=false;
 const closeOnce=()=>{ if(shut) return; shut=true; try { socket.close(); } catch { /* closed */ } };
 socket.addEventListener('message',event=>{
  if(watch.socket!==socket||typeof event.data!=='string'||event.data.length>bodyLimit) return;
  let frame; try { frame=JSON.parse(event.data); } catch { return; }
  take(watch,frame);
 });
 const closed=event=>{
  if(watch.socket!==socket) return;
  watch.socket=null; watch.chat.attached=false;
  unanswered(watch);
  // Closed with the route's own refusal (4004: no such chat or profile): nothing to watch for now, so no Turn is followed and
  // the page reads the session; the chat may be made later, so the route is asked again at the slowest pace. Anything else
  // is a drop, asked again at once.
  if(event?.code===4004||event?.code===4401) watch.failures=Math.max(watch.failures,triesMost);
  reattach(watch);
 };
 socket.addEventListener('close',closed);
 // An error on an open socket is followed by its close, which carries the route's code: the socket is closed here. One that
 // never opened (the Engine down, restarting or refusing) is told by the error alone, with no close after it: a drop.
 socket.addEventListener('error',()=>{ if(socket.readyState===WebSocket.OPEN) closeOnce(); else closed(); });
}

/** The Turn the watch followed is told as ended, and what was read of its stream is forgotten with it: the Engine may replay
 * the same Turn, and its start is then taken as the start of a Turn to follow, not as a frame already read.
 * @param {any} watch */
function unfollow(watch) {
 ended(watch.chat,'failed',{cause:'unfollowed'});
 watch.chat.seq=0; watch.generation=null;
}

/** @param {any} watch */
function reattach(watch) {
 if(watch.gone||watch.timer) return;
 if(watch.failures>=triesMost&&watch.chat.turn) {
  // The Engine did not answer for about a minute: the Turn followed is told as ended, and its page reads the session, which
  // holds what it did. The watch goes on asking, at the slowest pace, while a reader is on the chat.
  unfollow(watch);
 }
 const wait=Math.min(500*2**Math.min(watch.failures++,triesMost),watchRetry.most);
 watch.timer=setTimeout(()=>{ watch.timer=null; if(!watch.gone&&!watch.socket) attach(watch); },wait);
 watch.timer.unref?.();
}

/** One frame of the route: the state the watch attached with, a beat, or the chat's own event. @param {any} watch @param {any} frame */
function take(watch,frame) {
 // The route's answer to a call this process made (`callRoute`).
 if(frame&&typeof frame==='object'&&frame.method===undefined&&frame.id!==undefined&&('result' in frame||'error' in frame)) {
  const open=watch.calls.get(frame.id); if(!open) return;
  watch.calls.delete(frame.id); clearTimeout(open.timer);
  open.settle('error' in frame?{error:frame.error&&typeof frame.error==='object'?frame.error:{}}:{result:frame.result});
  return;
 }
 if(frame?.method!=='event'||!frame.params||typeof frame.params!=='object') return;
 const params=frame.params; const chat=watch.chat;
 if(params.type==='watch.beat') return;
 if(params.type==='watch.attached') {
  const payload=params.payload??{};
  watch.failures=0; chat.attached=true;
  watch.settledAt=Number.isSafeInteger(payload.last_sequence)?payload.last_sequence:0;
  watch.running=payload.running===true&&Number.isSafeInteger(payload.execution_generation)?payload.execution_generation:null;
  // A Turn this process followed that the Engine no longer runs (it restarted, or ended while the watch was away): ended.
  // The same when the Engine runs another Turn than the one followed: the one that ran ended while the watch was away, and
  // only the one running now is replayed.
  if(chat.turn&&(payload.running!==true||Number.isInteger(payload.execution_generation)&&watch.generation!==null&&payload.execution_generation!==watch.generation)) unfollow(watch);
  // A running Turn whose start the stream no longer holds is followed from here, its start unknown: one that replaced the
  // Turn followed, too, once that was told ended.
  if(!chat.turn&&payload.running===true&&payload.replayed!==true) {
   begin(chat,true);
   // Which Turn this is, so a second replacement before one of its frames comes is told too.
   if(Number.isInteger(payload.execution_generation)) { watch.generation=payload.execution_generation; chat.seq=0; }
  }
  return;
 }
 // The Turn that runs is the generation its frames carry: the one a Stop names.
 if(Number.isSafeInteger(params.execution_generation)) watch.running=params.execution_generation;
 if(params.type==='message.complete') watch.running=null;
 const event=eventOf(params);
 if(!event) return;
 // Each Turn numbers its frames afresh in the fake and the stream numbers on in the Engine: a new generation starts the
 // reading again either way, so a Turn's first frames are never taken for ones already read.
 const generation=params.execution_generation;
 if(Number.isInteger(generation)&&generation!==watch.generation) { watch.generation=generation; chat.seq=0; }
 // The frames from before the attach are played back: their time is not known from here.
 chat.replaying=Number.isSafeInteger(Number(params.seq))&&Number(params.seq)<=watch.settledAt;
 try { heard(chat,event); } finally { chat.replaying=false; }
}

/** A call to the plugin's route, answered with `{result}` or `{error:{code,message}}`, or `{lost:true}` when the connection
 * drops or says nothing within `callWait`. @param {any} watch @param {string} method @param {Record<string,unknown>} params
 * @returns {Promise<{result?:any,error?:{code?:number,message?:string},lost?:true}>} */
function callRoute(watch,method,params) {
 const socket=watch.socket;
 if(!socket||socket.readyState!==WebSocket.OPEN) return Promise.resolve({lost:true});
 const id=`c${++watch.asked}`;
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{ watch.calls.delete(id); resolve({lost:true}); },callWait.ms);
  timer.unref?.();
  watch.calls.set(id,{timer,settle:resolve});
  try { socket.send(JSON.stringify({id,method,params})); }
  catch { watch.calls.delete(id); clearTimeout(timer); resolve({lost:true}); }
 });
}

/** The calls still waiting when the connection closes are answered as lost. @param {any} watch */
function unanswered(watch) {
 for(const [id,open] of [...watch.calls]) { watch.calls.delete(id); clearTimeout(open.timer); open.settle({lost:true}); }
}

/** A Stop (#2082, ADR 0041 item 5): the Turn this process follows on the Agent's Team chat, stopped with the Engine's own
 * `session.interrupt` through the watch, naming the Turn's execution generation. Answers `stopped` with that generation,
 * `none` for a chat the attached watch knows has no Turn open, `over` when the Engine says the Turn it named is not the one
 * running (it ended on its way), `unreachable` when no attached watch can ask and `failed` for any other refusal.
 * @param {string} agent
 * @returns {Promise<{state:'stopped',generation:number}|{state:'none'|'over'|'unreachable'|'failed'}>} */
export async function stopTeamChatTurn(agent) {
 const watch=watches().get(teamChatKey(agent));
 // Only a watch attached to the Engine knows the chat is idle: with none held, or one not attached yet, a Turn may be running
 // that this process has not been told of (#2745).
 if(!watch||watch.gone||!watch.chat.attached||!watch.socket) return {state:'unreachable'};
 const generation=watch.running;
 if(!watch.chat.turn||!Number.isSafeInteger(generation)) return {state:'none'};
 // The watch is held until the Engine answers or the wait ends, though the last reader leaves meanwhile (#2725).
 watch.holds++;
 try {
  const answer=await callRoute(watch,'interrupt',{execution_generation:generation});
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.code===staleCode||/stale_generation/.test(String(answer.error.message??''))?'over':'failed'};
  // The Engine answers a Turn that ended on its way, its generation still the last one, with the session idle and stops
  // nothing: nobody stopped it.
  if(answer.result?.execution_state==='idle') return {state:'over'};
  return {state:'stopped',generation};
 } finally {
  watch.holds--;
  if(!watch.gone&&!watch.readers.size&&!watch.end) endLater(watch);
 }
}

/** The watch let go a moment after its last reader, unless a Stop still waits on it, which lets it go itself when it settles.
 * @param {any} watch */
function endLater(watch) {
 watch.end=setTimeout(()=>{ watch.end=null; if(!watch.readers.size&&!watch.holds) letGoOf(watch); },watchGrace.ms);
 watch.end.unref?.();
}

/** The watch of an Agent's Team chat, held while a reader is on it: made and attached when the first reader comes, ended a
 * moment after the last goes. Answers the reader's way out. The connection is `{address,key,managementAddress,profile}`.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{agent:string,company:string}} of @returns {{leave:()=>void}} */
export function watchTeamChat(connection,{agent,company}) {
 const key=teamChatKey(agent);
 let watch=watches().get(key);
 if(!watch) {
  const link={byLive:new Map(),socket:null,connection};
  const chat=newChat(key,link,connection.profile);
  chat.stored=key; chat.team=true;
  keep(key,chat); held.of.set(key,{company,agent,team:true});
  watch={key,connection:{address:connection.address,key:connection.key,managementAddress:connection.managementAddress,profile:connection.profile},chat,socket:null,readers:new Set(),timer:null,end:null,gone:false,failures:0,generation:null,settledAt:0,running:null,calls:new Map(),asked:0,holds:0};
  watches().set(key,watch);
  attach(watch);
 }
 clearTimeout(watch.end); watch.end=null;
 const reader={}; watch.readers.add(reader);
 const mine=watch;
 return {leave() {
  if(!mine.readers.delete(reader)||mine.readers.size) return;
  endLater(mine);
 }};
}

/** A watch ended: its connection closed, its retry stopped, and the Turn it followed let go with it (a page that reads again
 * reads the session). @param {any} watch */
function letGoOf(watch) {
 watch.gone=true; clearTimeout(watch.timer); watch.timer=null;
 const socket=watch.socket; watch.socket=null; watch.chat.attached=false;
 unanswered(watch);
 try { socket?.close(); } catch { /* closed */ }
 if(watches().get(watch.key)===watch) watches().delete(watch.key);
 // Its record of a Turn it will not follow any more is dropped with it, so a later watch starts from the Engine's state.
 held.chats.delete(watch.key); held.of.delete(watch.key);
}

/** Every watch ended (tests). */
export function forgetWatches() {
 for(const watch of [...watches().values()]) { clearTimeout(watch.end); letGoOf(watch); }
}
