import { holds } from '../../holding.mjs';
import { bodyLimit, engineSocket } from '../transport.mjs';
import { held } from '../../open-turns.mjs';
import { keep, newChat, nextWrite } from './chats.mjs';
import { askedRow } from './asked-row.mjs';
import { begin, ended, heard } from './events.mjs';
import { asked, namedSettle, settle } from './requests.mjs';
import { heldAtStop, shelfRead, shelfTold, subagentFrame } from './team-shelf.mjs';

// A Team chat's watch (#2081, ADR 0041 items 4 and 8): while at least one Member has an Agent's Team chat open, this
// process holds one connection to gtmworks's plugin route inside that Agent's Engine (lib/engine/gtmworks-plugin/
// team_watch.py), which attaches to the Agent's Bot Chat as the Engine's own viewer and carries the session's frames here.
// The frames are read into the Conversation's own events (`heard`, events.mjs), so a Team chat's Turn is drawn from the same
// shapes a private Conversation's is, by the same reader (`turnLines`, lib/conversation-live.mjs); the chat is kept under
// its own key beside the Conversations (`teamChatKey`). Nobody's page opens the Engine's socket: a page reads this
// process's lines, one per Member, and the watch ends a moment after the last of them goes. With nobody on the chat no
// connection is held, and the Engine's own behaviour stands (a Turn runs; a question asked then is declined at once).
// The message itself is still a Run (lib/engine/bot-chat.mjs), whose delivery id names its writer; nothing here sends one.
// A Stop (#2082, ADR 0041 item 5) is a call to the route's `interrupt` with the generation of the Turn the watch follows, never one
// a page names. The Run's own stop cannot end a Bot Chat's Turn.
// A question or a Permission request the Turn waits on (#2083, ADR 0041 items 6 and 7) is the Conversation's own request
// (requests.mjs `asked`), read from the session's prompt frame or from the prompts the attach names, so the page draws the same
// card a private Conversation does. It is answered by a call to the route's `clarify` or `approve`, naming the prompt by the
// Engine's id and the generation of the Turn that asked it, both as this process read them; the first answer settles it, and a
// later one is told it was taken, with who answered when it was answered here.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// shortcut: a Turn already running when the watch attaches is read from the stream's start (`session.events.since`); when the
// Engine's stream no longer holds its start, the Steps before the attach are left to the session's own read after the
// reply. Upgrade when a Team chat Turn is seen to outlast the stream's ring.

/** How long a watch outlives its last reader, so a page that reads again between two Turns finds it still attached. */
export const watchGrace={ms:1500};
/** The longest wait between two tries of the route (ms). */
export const watchRetry={most:15000};
// How long a Stop waits for the running Turn's frames after the attach (ms).
const replayWait={ms:3000};
// Tries to attach again before a Turn the watch followed is told as ended: about a minute, as the socket holder's.
const triesMost=8;
const pluginRoute='/api/plugins/gtmworks/team-chat-watch';
/** How long a call to the route waits for its answer (ms). */
const callWait={ms:10000};
/** The code the Engine answers a Stop for a Turn that is no longer the one running (`stale_generation`). */
const staleCode=4009;
/** How many answered prompts a watch remembers who answered, for a later answer to be told. */
const answeredMost=50;

/** The key a Team chat is kept under beside the Conversations. @param {string} agent */
export const teamChatKey=agent=>`team-chat:${agent}`;

/** One watch per Team chat, kept where the holder keeps its state. */
const watches=()=>(held.watches??=new Map());

/** Whether a watch is attached or attaching for the Agent's Team chat now: false with nobody on the chat (tested).
 * @param {string} agent */
export const watchingTeamChat=agent=>watches().has(teamChatKey(agent));

// The place a watch is held (#2844): the Engine and the profile it was opened on. An Agent moved to another profile or Engine
// while its chat is open has its watch opened again where it is now, its readers carried over, so they follow, stop and answer
// the chat that is the Agent's; the old chat's Turn is told as ended to them, and the page reads the session the Agent has now.
/** @param {{address:string,managementAddress?:string,profile:string}} connection */
const placeOf=connection=>JSON.stringify([connection.address,connection.managementAddress??'',connection.profile]);
// A place carries when it was read (`readAt`, lib/engine/handle.mjs agentEngine, #2957): when the read began and when its
// answer came. Only a place whose read began after the read of the watch's own place answered can move the watch; one read
// before it, or while it was being read, may be the older, and never moves the watch back. A later read of the same place
// is recorded in the watch's read, which keeps the newest start of any read of that place and the latest answer (#3122). A Stop that read the Agent's
// place, then waited on the database while the live route followed a move, asks the chat the Agent has now; the live route's
// next check moves the watch if the Agent truly moved again. A place with no time is taken as read now.
/** @typedef {{from:number,to:number}} PlaceRead */
/** @param {{readAt?:PlaceRead}} connection @returns {PlaceRead} */
const readOf=connection=>connection.readAt??{from:performance.now(),to:performance.now()};
/** @param {any} watch @param {import('../handle.mjs').ProfileConnection} connection */
const staleFor=(watch,connection)=>!!connection.readAt&&connection.readAt.from<=watch.readAt.to;
/** Whether the given place is another than the watch's and was read while the watch's own latest read was, so either place
 * may be the Agent's: a Stop or an answer is then declined, never sent to a chat the Agent may have left (#3156). A read
 * that ended before the watch's latest began is simply older, and one with no time is read now. */
/** @param {any} watch @param {import('../handle.mjs').ProfileConnection} connection */
const unsettledFor=(watch,connection)=>!!connection.readAt&&placeOf(watch.connection)!==placeOf(connection)
 &&connection.readAt.from<=watch.readAt.to&&connection.readAt.to>=watch.readAt.from;

/** The Agent's watch, held where the Agent is now: one held on another profile or Engine is let go and opened again on
 * `connection`. Without a connection, or with one that may have been read before the watch's own place, the watch as it is.
 * Undefined with none held. @param {string} agent @param {import('../handle.mjs').ProfileConnection} [connection] */
export function placed(agent,connection) {
 const watch=watches().get(teamChatKey(agent));
 if(!watch||!connection) return watch;
 // A read that confirms the watch's place is recorded in the watch's read: the newest start of any read of that place, whose
 // data is the freshest, and the latest answer (#3122). A place read before then is older than the Agent's place now, so a
 // Stop that read the place the Agent left between a move and a move back never moves the watch there, and a read that began
 // before the newest one never widens the watch back over a Stop older than that one (#3156).
 if(placeOf(watch.connection)===placeOf(connection)) {
  if(connection.readAt) watch.readAt={from:Math.max(watch.readAt.from,connection.readAt.from),to:Math.max(watch.readAt.to,connection.readAt.to)};
  return watch;
 }
 if(staleFor(watch,connection)) return watch;
 const old=watch.chat;
 if(old.turn) ended(old,'failed',{cause:'unfollowed'});
 const readers=[...watch.readers]; watch.readers.clear();
 clearTimeout(watch.end); watch.end=null;
 watch.moved=true;
 // A call already on its way (a Stop or an answer the Engine may have taken) keeps the old connection until it is answered,
 // so it is told what the Engine did and who acted is kept; nothing else is read from that connection (#2957).
 if(watch.calls.size) retire(watch); else letGoOf(watch);
 // The new chat goes on from the old one's events and numbers, with its listeners and readers: a reader waiting on the old
 // chat wakes on the new one, reads the old Turn's end from where it was, and then the new chat's events as they come.
 // Its events are a copy: the old chat is written no more, and a late write to it never takes a number the new one uses.
 const now=openWatch(connection,{agent:watch.agent,company:watch.company},{n:old.n,events:[...old.events],lastAt:old.lastAt,listeners:old.listeners,readers:old.readers});
 for(const reader of readers) { reader.watch=now; now.readers.add(reader); }
 if(!readers.length) endLater(now);
 // The goal and the loop of the chat the Agent left are not this one's, which may not be there yet to read (#5069).
 if(watch.shelf) shelfTold(now,null);
 return now;
}

/** The Agent's watch opened again where the Agent is now, when it was held elsewhere (#2844): the live route asks it each time
 * it checks its reader's access again, so readers follow a move within that check's time. @param {any} connection @param {string} agent */
export function followTeamChat(connection,agent) { placed(agent,connection); }

/** Whether the Agent's watch cannot tell where the Agent is: the given place is another, and its read overlaps the watch's
 * own latest read, so either may be the Agent's. A Stop or an answer asks nothing then, and is declined (#3156); the live
 * route's next check moves the watch. A watch on the given place, or one with no watch held, is settled.
 * @param {string} agent @param {import('../handle.mjs').ProfileConnection} [connection] */
export function teamChatUnsettled(agent,connection) {
 const watch=watches().get(teamChatKey(agent));
 return !!watch&&!!connection&&unsettledFor(watch,connection);
}

/** Whether the watch is attached to the Engine, waiting for an attach in flight (#2838): the Engine counts the viewer before the
 * watch reads the state it attached with, so a call made in between waits for that state, not a moment. A watch already let
 * go, or trying again after a failure, is not attached; an attach that says nothing within `callWait` is taken as failed.
 * @param {any} watch @returns {Promise<boolean>} */
export function attachedNow(watch) {
 if(!watch||watch.gone) return Promise.resolve(false);
 if(watch.chat.attached&&watch.socket) return Promise.resolve(true);
 if(watch.failures>0||!watch.socket) return Promise.resolve(false);
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{ watch.waiters.delete(told); resolve(false); },callWait.ms);
  timer.unref?.();
  const told=(/** @type {boolean} */ attached)=>{ clearTimeout(timer); resolve(attached&&!watch.gone&&!!watch.socket); };
  watch.waiters.add(told);
 });
}

/** The calls waiting on the attach in flight are told how it went. @param {any} watch @param {boolean} attached */
function toldAttach(watch,attached) {
 const waiting=[...watch.waiters]; watch.waiters.clear();
 for(const told of waiting) told(attached);
}

/** The Engine's frame of a Bot Chat's session in the shape the socket's events have, which `heard` reads: the session
 * stream's `tool_call_id` is the socket's `tool_id`, its `tool.complete` carries the answer as text and `is_error`, and its
 * `message.complete` names its outcome rather than a status. A frame with no Step, word or end to draw is null.
 * @param {any} frame @returns {any|null} */
function eventOf(frame) {
 const payload=frame?.payload&&typeof frame.payload==='object'?frame.payload:{};
 const same={type:frame.type,seq:frame.seq};
 switch(frame?.type) {
 case 'message.start': case 'message.delta': case 'thinking.delta': case 'reasoning.delta': case 'reasoning.available': return {...same,payload};
 // The box that connects an App (#4561), and the end of the one for a sign-in (#5402): the same frames as the socket's.
 case 'connection.request': case 'connection.update': case 'request.cancel': return {...same,payload};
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
 catch { toldAttach(watch,false); reattach(watch); return; }
 watch.socket=socket;
 let shut=false;
 const closeOnce=()=>{ if(shut) return; shut=true; try { socket.close(); } catch { /* closed */ } };
 socket.addEventListener('message',event=>{
  if(watch.socket!==socket||typeof event.data!=='string'||event.data.length>bodyLimit) return;
  let frame; try { frame=JSON.parse(event.data); } catch { return; }
  // A watch the Agent moved away from hears only the answers to its calls still on their way (#2957).
  if(watch.retired) { answeredCall(watch,frame); return; }
  take(watch,frame);
 });
 const closed=event=>{
  if(watch.socket!==socket) return;
  watch.socket=null; watch.chat.attached=false;
  unanswered(watch); toldAttach(watch,false);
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
 watch.chat.seq=0; watch.generation=null; watch.prompts.clear();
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

/** Whether a held prompt is a later Turn's than `generation`, so it waits past that Turn's end. @param {any} prompt @param {number|null} generation */
const laterThan=(prompt,generation)=>{ const its=generationOf(prompt.execution_generation); return its!==null&&generation!==null&&its>generation; };

/** A frame's or a prompt's Turn, by its execution generation; null when it names none. @param {unknown} value */
const generationOf=value=>Number.isSafeInteger(value)?/** @type {number} */(value):null;

/** Whether `generation` is an older Turn's than the one the watch follows while it is open. @param {any} watch @param {number|null} generation */
const olderThanFollowed=(watch,generation)=>!!watch.chat.turn&&generation!==null&&watch.generation!==null&&generation<watch.generation;

/** The Turn the watch follows is told ended when `generation` is a later Turn's (#3244): that Turn is over, though its end was
 * never read (it came while the watch was away), so the later Turn is begun as its own, never read into the old one.
 * @param {any} watch @param {number|null} generation */
function endedBy(watch,generation) {
 if(watch.chat.turn&&generation!==null&&watch.generation!==null&&generation>watch.generation) unfollow(watch);
}

/** A prompt of the Turn the watch follows, as the session's frame and the attach's state carry it (the shape of
 * `gateway/session_pending_controls.py`: `kind`, `prompt_id`, `execution_generation`, and a question's words and choices or a
 * Permission request's command, description and choices), asked as the Conversation's own request, so a page draws its card.
 * One that comes before its Turn's start is read (a replay sends the state first) waits for it, by its id (#3244). It belongs to the
 * Turn of its generation: one of a later generation than the Turn followed says that Turn is over, though its end was never read
 * (it came while the watch was away), so it is told ended and the prompt waits for its own Turn's start; one of an earlier
 * generation is an older Turn's, which waits on nothing now. @param {any} watch @param {any} prompt */
function prompted(watch,prompt) {
 if(!prompt||typeof prompt!=='object') return;
 const id=typeof prompt.prompt_id==='string'?prompt.prompt_id:'';
 const frame=prompt.kind==='clarify'?{id,method:'clarify',params:{questions:[{qid:id,question:prompt.question,choices:prompt.choices,multi_select:prompt.multi_select}]}}
  :prompt.kind==='approval'?{id,method:'approval',params:{request_id:id,description:prompt.description,command:prompt.command,choices:prompt.choices,pattern_keys:prompt.pattern_keys,pattern_key:prompt.pattern_key}}:prompt.kind==='sign_in'?{id,method:prompt.method,params:prompt.params}:null;
 if(!frame||!id) return;
 const generation=generationOf(prompt.execution_generation);
 if(olderThanFollowed(watch,generation)) return;
 endedBy(watch,generation);
 if(!watch.chat.turn) { watch.prompts.set(id,prompt); return; }
 asked(watch.chat,frame);
 const open=watch.chat.requests.get(id);
 // The Turn that asked it, which the Engine checks the answer against.
 if(open&&open.generation===undefined) open.generation=Number.isSafeInteger(prompt.execution_generation)?prompt.execution_generation:watch.running;
}

/** The route's answer to a call this process made (`callRoute`), settled; false for any other frame. @param {any} watch @param {any} frame */
function answeredCall(watch,frame) {
 if(!(frame&&typeof frame==='object'&&frame.method===undefined&&frame.id!==undefined&&('result' in frame||'error' in frame))) return false;
 const open=watch.calls.get(frame.id); if(!open) return true;
 watch.calls.delete(frame.id); clearTimeout(open.timer);
 open.settle('error' in frame?{error:frame.error&&typeof frame.error==='object'?frame.error:{}}:{result:frame.result});
 callsDone(watch);
 return true;
}

/** One frame of the route: the state the watch attached with, a beat, or the chat's own event. @param {any} watch @param {any} frame */
function take(watch,frame) {
 if(answeredCall(watch,frame)) return;
 if(frame?.method!=='event'||!frame.params||typeof frame.params!=='object') return;
 const params=frame.params; const chat=watch.chat;
 if(params.type==='watch.beat') return;
 if(params.type==='watch.attached') {
  const payload=params.payload??{};
  watch.failures=0; chat.attached=true;
  // The chat's session as the route attached to it (#3122): who stops or answers through this watch is kept against it.
  if(typeof payload.session==='string'&&payload.session) watch.session=payload.session;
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
  // The prompts the running Turn waits on now: a watch that attaches while one waits draws its card (#2083).
  if(payload.running===true&&Array.isArray(payload.prompts)) for(const prompt of payload.prompts) prompted(watch,prompt);
  toldAttach(watch,true);
  for(const reader of [...watch.readers]) reader.attached?.();
  void shelfRead(watch);
  return;
 }
 // The goal and the loop of the chat (#5069), which are no Turn's: told whichever Turn runs.
 if(params.type==='session.control.update') { shelfTold(watch,params.payload?.control); return; }
 // Nor is a sub-agent's event (#5412): it goes on after its Turn ended, and never moves the Turn followed.
 if(String(params.type).startsWith('subagent.')) { subagentFrame(watch,params); return; }
 // A frame of an older Turn than the one followed, while it is open, is that older Turn's, which is over: nothing of it is read
 // into the Turn open now (#3244), as an older Turn's prompt is not. With no Turn open it counts: an Engine started again numbers
 // its Turns afresh.
 if(olderThanFollowed(watch,generationOf(params.execution_generation))) return;
 // The Turn that runs is the generation its frames carry: the one a Stop names.
 if(Number.isSafeInteger(params.execution_generation)) watch.running=params.execution_generation;
 if(params.type==='message.complete') watch.running=null;
 // A question or a Permission request the Turn now waits on (#2083), or the box for a sign-in (#5402).
 if(['clarify.request','approval.request','sign_in.request'].includes(params.type)) { prompted(watch,params.payload); return; }
 const event=eventOf(params);
 if(!event) return;
 // Each Turn numbers its frames afresh in the fake and the stream numbers on in the Engine: a new generation starts the
 // reading again either way, so a Turn's first frames are never taken for ones already read.
 const generation=generationOf(params.execution_generation);
 endedBy(watch,generation);
 if(generation!==null&&generation!==watch.generation) { watch.generation=generation; chat.seq=0; }
 // The frames from before the attach are played back: their time is not known from here.
 chat.replaying=Number.isSafeInteger(Number(params.seq))&&Number(params.seq)<=watch.settledAt;
 try { heard(chat,event); } finally { chat.replaying=false; }
 // A prompt read before its Turn's start is asked once the Turn is open; one left when its Turn ends no longer waits, and one of a
 // later Turn waits for that Turn's start (#3244).
 if(watch.prompts.size&&chat.turn) { const waiting=[...watch.prompts.values()]; watch.prompts.clear(); for(const prompt of waiting) prompted(watch,prompt); }
 if(!chat.turn) for(const [id,prompt] of [...watch.prompts]) if(!laterThan(prompt,generation)) watch.prompts.delete(id);
}

/** A call to the plugin's route, answered with `{result}` or `{error:{code,message}}`, or `{lost:true}` when the connection
 * drops or says nothing within `wait` (ms). @param {any} watch @param {string} method @param {Record<string,unknown>} params
 * @param {number} [wait]
 * @returns {Promise<{result?:any,error?:{code?:number,message?:string},lost?:true}>} */
export function callRoute(watch,method,params,wait=callWait.ms) {
 const socket=watch.socket;
 if(!socket||socket.readyState!==WebSocket.OPEN||!holds()) return Promise.resolve({lost:true});
 const id=`c${++watch.asked}`;
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{ watch.calls.delete(id); resolve({lost:true}); callsDone(watch); },wait);
  timer.unref?.();
  watch.calls.set(id,{timer,settle:resolve});
  try { socket.send(JSON.stringify({id,method,params})); }
  catch { watch.calls.delete(id); clearTimeout(timer); resolve({lost:true}); callsDone(watch); }
 });
}

/** The calls still waiting when the connection closes are answered as lost. @param {any} watch */
function unanswered(watch) {
 for(const [id,open] of [...watch.calls]) { watch.calls.delete(id); clearTimeout(open.timer); open.settle({lost:true}); }
 callsDone(watch);
}

/** A Stop (#2082, ADR 0041 item 5): the Turn this process follows on the Agent's Team chat, stopped with the Engine's own
 * `session.interrupt` through the watch, naming the Turn's execution generation. Answers `stopped` with that generation,
 * `none` for a chat the attached watch knows has no Turn open, `over` when the Engine says the Turn it named is not the one
 * running (it ended on its way), `unreachable` when no attached watch can ask and `failed` for any other refusal. A stop names
 * the Bot Chat session the Engine answered from (#3122), null when the route did not name it.
 * `declined` when the given place was read while the watch's own latest read was, and is another: which chat is the Agent's
 * is not settled, so nothing is sent to a chat the Agent may have left (#3156).
 * `may`: whether this person's answer is taken on the request as this process holds it (a build, #5027); `notAllowed` when not.
 * `connection`: where the Agent is now; a watch held elsewhere is opened again there first (#2844), so the Stop asks the
 * Agent's chat, never the old one.
 * @param {string} agent @param {{address:string,key:string,managementAddress?:string,profile:string}} [connection]
 * @returns {Promise<{state:'stopped',generation:number,session:string|null}|{state:'none'|'over'|'unreachable'|'failed'|'declined'}>} */
export async function stopTeamChatTurn(agent,connection) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection);
 // Only a watch attached to the Engine knows the chat is idle: with none held, or one that could not attach, a Turn may be
 // running that this process has not been told of (#2745). One attaching now is waited for (#2838). The watch is held while
 // it is, though the last reader leaves meanwhile.
 if(!watch) return {state:'unreachable'};
 watch.holds++;
 let attached;
 try { attached=await attachedNow(watch); }
 finally { unhold(watch); }
 // The Agent moved while the Stop waited for the attach: it asks the chat the Agent has now (#2957).
 if(!attached&&watch.moved) return stopTeamChatTurn(agent);
 if(!attached) return {state:'unreachable'};
 // The attach says a Turn runs before its earlier frames come: a Stop asked as the watch attaches, as for a chat no page
 // was on, waits for them.
 for(const ends=Date.now()+replayWait.ms;!watch.chat.turn&&Number.isSafeInteger(watch.running)&&!watch.gone&&Date.now()<ends;) await new Promise(resolve=>setTimeout(resolve,20));
 const generation=watch.running;
 // A goal's Turn may just have ended, its next one not begun: what stands is held all the same (#5069).
 if(!watch.chat.turn||!Number.isSafeInteger(generation)) return {state:await heldAtStop(watch)?'none':'unreachable'};
 // The watch is held until the Engine answers or the wait ends, though the last reader leaves meanwhile (#2725).
 watch.holds++;
 // The Turn's end may arrive before the Engine's answer: the stop is this process's from the moment it is sent, so the
 // boundary the Engine closes the Turn with is marked as a Member's stop once it ends (#3194, events.mjs).
 const chat=watch.chat;
 const turn=chat.turn;
 const session=watch.session;
 /** @type {any} */ let stopping=null;
 let stopped=false;
 try {
  // The mark is bound to the stopped Turn's own message (#3225): the Engine's row of it, read before the Stop is sent, while
  // that Turn still runs. A row that could not be read binds nothing, and nothing is marked. A Turn that ended while its row
  // was read is over: nothing is sent, and the Stop record of a Turn that began meanwhile is left as it is.
  // An Engine slow to read it does not hold the Stop: the mark then waits for the row (`late`, #4595, events.mjs).
  const bound=session?await askedRow(watch,session):{};
  if(chat.turn!==turn||watch.running!==generation) return {state:await heldAtStop(watch)?'over':'unreachable'};
  stopping={turn,at:nextWrite(),...(session?{mark:{connection:watch.connection,profile:watch.connection.profile,session,...bound}}:{})};
  chat.stopping=stopping;
  const answer=await callRoute(watch,'interrupt',{execution_generation:generation});
  if(answer.lost) return {state:'unreachable'};
  if(answer.error) return {state:answer.error.code===staleCode||/stale_generation/.test(String(answer.error.message??''))?'over':'failed'};
  // The Engine answers a Turn that ended on its way, its generation still the last one, with the session idle and stops
  // nothing: nobody stopped it.
  if(answer.result?.execution_state==='idle') return {state:'over'};
  stopped=true;
  // The watch is held for a late row too, though the last reader leaves: it alone tells whether a later Turn began meanwhile.
  if(bound.late) { watch.holds++; void bound.late.then(()=>unhold(watch)); }
  return {state:'stopped',generation,session:watch.session};
 } finally {
  if(!stopped&&stopping&&chat.stopping===stopping) chat.stopping=null;
  unhold(watch);
 }
}

/** What held the watch past its last reader is done. @param {any} watch */
export function unhold(watch) {
 watch.holds--;
 if(!watch.gone&&!watch.readers.size&&!watch.end) endLater(watch);
}

/** An answer to a question or a Permission request the Turn the watch follows waits on (#2083, ADR 0041 items 6 and 7), by the
 * Engine's id of the prompt: a question's one answer (its words, or several picks as one JSON list of their words, as Hermes
 * Desktop sends them), or a Permission request's choice, one the request offered. It goes through the route's `clarify` or
 * `approve` with the generation of the Turn that asked it. One answer at a time: while one is on its way, or once one settled
 * it, another is `taken`, with who answered when this process knows. `by` names who answered once the Engine took it, told
 * the Bot Chat session the Engine answered from (#3122, null when the route did not name it); the
 * request is settled with that name, so every reader's card says who answered. `gone`: no such prompt waits now (the Turn
 * ended, or the Engine no longer waits on it); `unreachable`: no attached watch can ask; `failed`: any other refusal.
 * `declined` when the given place was read while the watch's own latest read was, and is another: which chat is the Agent's
 * is not settled, so the answer is not sent to a chat the Agent may have left (#3156).
 * `connection`: where the Agent is now; a prompt the watch read on a chat the Agent has left is `gone` (#2844), and nothing
 * is sent to that chat.
 * @param {string} agent
 * @param {{prompt:string,answer?:string|string[],choice?:import('./requests.mjs').TurnChoice,leave?:true,may?:(ask:import('./requests.mjs').TurnAsk)=>boolean,by:(session:string|null)=>Promise<string|null>}} given
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} [connection]
 * @returns {Promise<{state:'answered',name:string|null}|{state:'taken',name:string|null}|{state:'gone'|'unreachable'|'failed'|'declined'|'notAllowed'}>} */
export async function answerTeamChatPrompt(agent,{prompt,answer,choice,leave,may,by},connection) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const before=watches().get(teamChatKey(agent));
 const watch=placed(agent,connection);
 if(watch!==before) return {state:'gone'};
 const chat=watch?.chat;
 const open=chat?.requests.get(prompt);
 if(watch?.answered.has(prompt)) return {state:'taken',name:watch.answered.get(prompt)??null};
 // A watch attaching now is waited for, as a Stop waits (#2838): one the live route just opened where the Agent moved holds no
 // prompt of the chat the Agent left, which is then told gone, not unreachable (#2844).
 if(!watch) return {state:'unreachable'};
 if(!open) {
  watch.holds++;
  let attached;
  try { attached=await attachedNow(watch); }
  finally { unhold(watch); }
  // The Agent moved while the answer waited for the attach: the prompt was the chat's it left (#2957).
  if(!attached&&watch.moved) return {state:'gone'};
  if(!attached) return {state:'unreachable'};
  return watch.chat.requests.has(prompt)?answerTeamChatPrompt(agent,{prompt,answer,choice,leave,may,by},connection):{state:'gone'};
 }
 if(watch.gone||!chat.attached||!watch.socket) return {state:'unreachable'};
 if(open.claimed) return {state:'taken',name:null};
 const question=open.ask.kind==='question';
 // A box for a person's press (#4561, #4563) is only ever closed from here, by the card's own id.
 const box=open.ask.kind==='box';
 if(box?leave!==true:question?answer===undefined||choice!==undefined:choice===undefined||!open.ask.choices.includes(choice)) return {state:'gone'};
 if(!box&&!Number.isSafeInteger(open.generation)) return {state:'gone'};
 if(may&&!may(open.ask)) return {state:'notAllowed'};
 open.claimed=true; watch.holds++;
 try {
  const params=box?{op_id:prompt}:question?{prompt_id:prompt,execution_generation:open.generation,answer:Array.isArray(answer)?JSON.stringify(answer):answer}:{prompt_id:prompt,execution_generation:open.generation,choice};
  const reply=await callRoute(watch,box?'connection':question?'clarify':'approve',params);
  if(reply.lost) { open.claimed=false; return {state:'unreachable'}; }
  if(reply.error) {
   // The Turn that asked it is over: it no longer waits.
   if(reply.error.code===staleCode||/stale_generation/.test(String(reply.error.message??''))) { settle(chat,prompt,{closed:true}); return {state:'gone'}; }
   open.claimed=false; return {state:'failed'};
  }
  // The Engine resolves the first answer only: one it did not resolve was answered first elsewhere, or no longer waited.
  if(!box&&reply.result?.status!=='resolved') { settle(chat,prompt,{closed:true}); return {state:'taken',name:null}; }
  // Settled at once with what the Engine took, before the name is kept: a Turn that ends meanwhile closes every request still
  // open, and this one is answered. Who answered follows as the same settlement with the name, for every reader.
  const how=box?{connected:[]}:question?{answers:[answer]}:{choice};
  watch.answered.set(prompt,null);
  if(watch.answered.size>answeredMost) watch.answered.delete(watch.answered.keys().next().value);
  settle(chat,prompt,how);
  const name=await by(watch.session).catch(()=>null);
  if(watch.answered.has(prompt)) watch.answered.set(prompt,name);
  // A chat the Agent moved away from meanwhile told its Turn ended: who answered is kept, and read back with the session (#2957).
  if(name&&!watch.moved) namedSettle(chat,open.turn,/** @type {any} */({id:prompt,kind:open.ask.kind,...how,by:name}));
  return {state:'answered',name};
 } finally {
  unhold(watch);
 }
}

/** The watch of the Agent's chat where the Agent is now: undefined when none is held, or the one held is on a chat the
 * Agent has left (#2844). Nothing is opened or let go. @param {string} agent @param {any} [connection] */
const watchHere=(agent,connection)=>{
 const watch=watches().get(teamChatKey(agent));
 return watch&&(!connection||placeOf(watch.connection)===placeOf(connection))?watch:undefined;
};

/** The question or Permission request the Agent's Team chat Turn waits on, by the Engine's id of the prompt, as this process
 * read it; null when no attached watch holds one by that id, on the chat the Agent has now. @param {string} agent
 * @param {string} prompt @param {any} [connection] @returns {import('./requests.mjs').TurnAsk|null} */
export function teamChatAsk(agent,prompt,connection) {
 const open=watchHere(agent,connection)?.chat.requests.get(prompt);
 return open?open.ask:null;
}

/** Who answered the Agent's Team chat prompt here, by the Engine's id of it, once an answer settled it: `{name}` (null when the
 * name could not be kept), or null for a prompt no answer from this process settled. @param {string} agent @param {string} prompt
 * @param {any} [connection] @returns {{name:string|null}|null} */
export function teamChatAnswered(agent,prompt,connection) {
 const answered=watchHere(agent,connection)?.answered;
 return answered?.has(prompt)?{name:answered.get(prompt)??null}:null;
}

/** The watch let go a moment after its last reader, unless a Stop still waits on it, which lets it go itself when it settles.
 * @param {any} watch @param {number} [ms] */
export function endLater(watch,ms=watchGrace.ms) {
 watch.end=setTimeout(()=>{ watch.end=null; if(!watch.readers.size&&!watch.holds) letGoOf(watch); },ms);
 watch.end.unref?.();
}

/** The watch of an Agent's Team chat, held while a reader is on it: made and attached when the first reader comes, ended a
 * moment after the last goes. Answers the reader's way out. `attached` is told each time the watch is attached, at once if it
 * already is: what the chat did before then no line tells (a chat's first message comes before the Engine has the chat, and the
 * watch refused meanwhile asks again at its slowest pace). `shelf`
 * is told the chat's goal and loop, what the watch holds of them at once (#5069). The connection is `{address,key,managementAddress,profile}`.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{agent:string,company:string}} of @param {()=>void} [attached]
 * @param {(shelf:import('./team-shelf.mjs').TeamShelf|null)=>void} [shelf] @returns {{leave:()=>void}} */
export function watchTeamChat(connection,{agent,company},attached,shelf) {
 const watch=placed(agent,connection)??openWatch(connection,{agent,company});
 clearTimeout(watch.end); watch.end=null;
 // A reader follows its watch when the watch is opened again where the Agent moved (#2844).
 const reader={watch,attached,shelf}; watch.readers.add(reader);
 if(watch.shelf!==undefined) shelf?.(watch.shelf);
 if(watch.chat.attached&&watch.socket) attached?.();
 return {leave() {
  const mine=reader.watch;
  if(!mine.readers.delete(reader)||mine.readers.size) return;
  endLater(mine);
 }};
}

/** A watch made on `connection` and attached, with no reader yet. `known`: what the chat of a watch it replaces (a move, #2957)
 * had, which its chat goes on from.
 * @param {import('../handle.mjs').ProfileConnection} connection @param {{agent:string,company:string}} of
 * @param {any} [known] */
export function openWatch(connection,{agent,company},known=undefined) {
 const key=teamChatKey(agent);
 const link={byLive:new Map(),socket:null,connection};
 const chat=newChat(key,link,connection.profile,known);
 chat.stored=key; chat.team=true;
 keep(key,chat); held.of.set(key,{company,agent,team:true});
 const watch={key,agent,company,connection:{address:connection.address,key:connection.key,managementAddress:connection.managementAddress,profile:connection.profile},chat,socket:null,readers:new Set(),timer:null,end:null,gone:false,failures:0,generation:null,settledAt:0,running:null,calls:new Map(),asked:0,holds:0,prompts:new Map(),answered:new Map(),waiters:new Set(),readAt:readOf(connection),moved:false,retired:false,session:null,shelf:undefined};
 watches().set(key,watch);
 attach(watch);
 return watch;
}

/** A watch ended: its connection closed, its retry stopped, and the Turn it followed let go with it (a page that reads again
 * reads the session). @param {any} watch */
function letGoOf(watch) {
 watch.gone=true; watch.retired=false; clearTimeout(watch.timer); watch.timer=null;
 const socket=watch.socket; watch.socket=null; watch.chat.attached=false;
 unanswered(watch); toldAttach(watch,false);
 try { socket?.close(); } catch { /* closed */ }
 retiredWatches().delete(watch);
 if(watches().get(watch.key)===watch) watches().delete(watch.key);
 // Its record of a Turn it will not follow any more is dropped with it, so a later watch starts from the Engine's state; a
 // chat that replaced it under the key (a move, #2957) stays.
 if(held.chats.get(watch.key)===watch.chat) { held.chats.delete(watch.key); held.of.delete(watch.key); }
}

/** The watches the Agent moved away from that still wait on a call's answer (#2957), kept where the holder keeps its state. */
const retiredWatches=()=>(held.retiredWatches??=new Set());

/** A watch the Agent moved away from while a call was on its way (#2957): no longer the Agent's watch, it neither follows the
 * chat nor attaches again, and keeps its connection only for the answers still owed; the last of them lets it go. @param {any} watch */
function retire(watch) {
 watch.gone=true; watch.retired=true; clearTimeout(watch.timer); watch.timer=null;
 toldAttach(watch,false);
 if(watches().get(watch.key)===watch) watches().delete(watch.key);
 retiredWatches().add(watch);
}

/** A watch the Agent moved away from is let go once no call waits on it. @param {any} watch */
function callsDone(watch) { if(watch.retired&&!watch.calls.size) letGoOf(watch); }

/** Every watch ended (tests). */
export function forgetWatches() {
 for(const watch of [...watches().values(),...retiredWatches()]) { clearTimeout(watch.end); letGoOf(watch); }
}
