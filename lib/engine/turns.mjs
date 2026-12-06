import { createHash, randomUUID } from 'node:crypto';
import { bodyLimit, engineSocket, managementAddress } from './transport.mjs';
import { stepDetail } from '../step-detail.mjs';
import { answersInside, bridgeCall, failedWhole, bridgeTools, callsInside, cleanPreview, connectorCall, failedResult, labelText, previewOf, sessionIdLike, stepTool } from './sessions.mjs';
import { manage, reachable } from './wire.mjs';
import { logActionFailure } from '../diagnostics.mjs';
import { referencePattern, referenceValue } from '../attachments.mjs';
import { workFolder } from '../agent-toolsets.mjs';
import { lookChoices } from '../agent-look-words.mjs';
import { held, openTurnsOf, turnWaits } from '../open-turns.mjs';
import { subagentId } from '../turn-cards.mjs';

// The socket holder (ADR 0046 items 1 and 2, #1473): a private Conversation's Turns run on the Engine's own chat channel,
// the management listener's JSON-RPC socket (/api/ws, tui_gateway/ in the pinned v0.23.0), as Hermes Desktop's chat
// drives it (docs/engine-probes/conversation-socket.md). This one process of gtmworks, the web server, holds one socket
// for each Engine, opened by the first act on it and kept open; nothing a person's page holds is on it. It says it
// answers the Engine's own requests (client.capabilities), so a Turn's Steps and its approvals are followed with no page
// open, and after a drop it resumes each session with a Turn open and plays back, by sequence number, what it missed.
//
// Its interface is a Conversation's acts and a Conversation's events: open its session (in a project's folder, #1497),
// send a message, stop its Turn, react to one of its messages, branch it into a new session (#1491), stage a file or
// an image a person referenced with "@" and read the toolsets it offers (#1501); an Agent's projects read, made, changed
// and deleted, and an idea asked of its model;
// and "the events of this Conversation since N", in gtmworks's own words (a Turn began, its thinking's next words, a Step started or
// ended, the reply's next words, the Turn ended). This is the only module that names a socket method, a live session id or a frame:
// a Conversation is known here by gtmworks's own id and by its stored session id, which the Engine's session routes read.
// One more act, import (#1498): a Claude Code or Codex session file a person uploads is written under the Engine's own
// HOME through its files route, where session.foreign.* finds it, imported into the Agent's profile by its handle, and
// the file removed again; the Engine reads only its own disk (docs/engine-probes/conversation-socket.md, section 14).
// It keeps the events of a Conversation's last two Turns in memory, for the last keptChats Conversations, and nothing
// else; gtmworks stores none of it (ADR 0033), and a Turn's record is the Engine's session, read through the routes it
// is read with today.
//
// Read in the pinned Engine's code, not run by the probe: prompt.submit's `queued: true` (contracts/prompt_voice.py,
// session_auto_continue.py _handle_busy_submit) is the Desktop's own queue drain. Without it a message sent while a Turn
// runs is taken by the Engine's busy mode, whose default redirects the running Turn; with it the message waits in the
// Engine's own queue and runs after (ADR 0046 item 4: the queue is the Engine's). session.create's `idempotency_key`
// (contracts/sessions.py) answers a create asked again with the session it made the first time.
//
// A Turn lives on the Engine, not in this process (#1486). When this process starts again (an update, a crash), the
// Engine's sessions with a Turn running are found by asking it (`runningSessions`, session.active_list) and each is
// resumed and played back from its first event, so its reader sees the Turn whole, from its start
// (lib/conversation-turns-resume.mjs). When the Engine restarts, the socket comes back to a new replay epoch: the live
// session is gone and its Turn with it, so the Turn open is ended as failed, `restarted`, and so are the messages that
// waited in the Engine's queue, which went with its process. The session is resumed all the same: the Engine runs a cut
// turn again on its own when it finds it fresh (session_auto_continue.py, read in code), and that is followed as a Turn
// it began.
// The Engine's own requests of a Turn (#1484): a question (`clarify`, one to five parts, each answered by its own
// clarify.lock, a skipped one by null, the last lock settling it) and a Permission request (`approval`, answered with
// approval.respond and the choice) are the Conversation's events too: asked, and settled with the answer, with the
// choice, or with none once the Engine stopped waiting (its `request.cancel`: its time limit, a stop, another surface).
// They are kept with the Turn whether or not a page reads it, so a person who opens the Conversation later answers them
// there; one the socket missed while it was away comes back with the playback (`open_requests`). Any other request of
// the Engine (a sudo, a secret, a window's read) is declined at once, so no Turn waits its time limit on it here.
// Read in the pinned Engine's code (tui_gateway/server_requests.py, methods_prompt.py, tools/clarify_batch.py), as Hermes
// Desktop's chat answers them (apps/desktop/src/components/assistant-ui/clarify/pending.tsx, store/prompts.ts).
// A Turn played back from its first event after this process started again (#1486) is asked its requests the same way:
// those still open come with `open_requests`, and one the Engine withdrew meanwhile is never asked.
//
// shortcut: a socket that drops with no Turn open is opened again by the next act, not at once; an Engine is held from
// this process's start only where a Turn ran on it (ADR 0046 item 2 asks for one at all times).
// A Turn the Engine runs whose start it no longer keeps (its replay ring holds a session's last 512 events) is begun
// here as its events are played back, from the first the Engine keeps: it can be stopped and its requests answered, its
// reader reads the rest of its reply, and the session holds the whole of it.
// A Turn a provider's rate limit ended, whose reset the Engine named (error_surface.resets_at on its message.complete,
// section 15 of the probe), is retried at that reset (#1493), as Hermes Desktop's chat retries it (apps/desktop
// assistant-message.tsx ScheduledRetryAction): the same call as its Retry, a prompt.submit that cuts the session before the
// person's message and sends its words again, so the Conversation holds them once. Desktop holds that timer in its window;
// here this process holds it, so the retry goes on with the person's page closed, as the Turn would have. Until it is
// sent, the retry is the Conversation's open Turn, named before it begins as a send is: Stop cancels it with nothing sent,
// and a message the person sends meanwhile lets it go, as Desktop's stops firing once its message is no longer the last.
// shortcut: a retry waiting when this process stops is not scheduled again by the next one: the Engine runs no Turn for
// it, so the resume at start (#1486) finds none, and the Conversation shows the limit with Try again.
// shortcut: a Turn is named by the send that started it in the order the Engine begins them (`waiting`); a Turn the
// Engine begins that no send of this process asked for takes the next send's name.

const callTime=15000;
// How long an image staged with no answer in time is waited for after it, to be let go (attachReference).
const lateWait=60000;
const reconnectMost=15000;
// Events of a Conversation kept for a reader who comes back: its last two Turns, and at most this many.
const keptEvents=2000;
// Conversations kept in memory: past this many, those with no Turn open and no reader are let go, the oldest first. One
// let go is opened again on its next act.
const keptChats=500;
// Tries to open a dropped socket again before the Turns it followed are told as ended: about a minute.
const triesMost=8;
// How long a message whose answer was lost waits for its Turn to begin before its name is let go: past the tries above.
const uncertainWait=90000;
// The longest wait a retry is scheduled for: a timer's own limit, as Desktop's (a monthly window's reset is too far).
const retryMost=2**31-1;
// The Engine's codes of a provider's rate limit (agent/error_classifier.py), as Desktop's retry at the reset reads them.
const rateLimits=new Set(['rate_limit','upstream_rate_limit']);

// A sub-agent a Turn handed work to (#1488; the probe's section 8, lines 16.1 to 16.5): its events come on the Conversation's session, most
// of them after the Turn ended, and are kept here by the sub-agent's own id, as one view of it: its goal, the Steps it
// made (`lines`, the newest keptLines of them, `count` in all), and how it ended. Its thinking and its progress lines are
// not kept: the progress repeats its Steps.
const keptLines=200;
// Sub-agents kept for a Conversation: past this many, those that ended are let go, the oldest first.
const keptSubagents=50;
/** @typedef {{id:string,goal:string,state:'working'|'done'|'failed'|'stopped',lines:{tool:string,preview:string|null}[],count:number,seconds?:number,summary?:string}} SubagentView */

/** @typedef {{qid:string,text:string,choices:string[],multiple:boolean}} AskedPart */
/** @typedef {'once'|'session'|'always'|'deny'} TurnChoice */
/** @typedef {{id:string,kind:'question',parts:AskedPart[]}|{id:string,kind:'permission',description:string,command:string,choices:TurnChoice[],keys:string[]}} TurnAsk */
/** @typedef {{id:string,kind:'question',answers:(string|string[]|null)[]}|{id:string,kind:'question',closed:true}|{id:string,kind:'permission',choice:TurnChoice}|{id:string,kind:'permission',expired:true}|{id:string,kind:'permission',closed:true}} TurnSettled */
/** A Turn that ended on a provider's rate limit says so (`cause`) with the reset the Engine named (`resetsAt`, epoch
 * milliseconds); when its retry is scheduled, the retry's name and when it is sent (`retry`). A retry cancelled ends
 * stopped with the same cause. A Turn the Engine's restart cut says that (`cause` restarted), with no reset.
 * @typedef {{cause?:'rateLimit'|'restarted',resetsAt?:number,retry?:{turn:string,at:number}}} TurnLimit */
// A Turn's thinking (#1487): `ms` is how long the Turn has thought so far, and the end's `thought` how long it thought in
// all, for a Turn that thought; neither when part of it was played back after a drop, whose time this process cannot know.
/** @typedef {{n:number,turn:string}&({kind:'turn'}|{kind:'thought',text:string,ms?:number}|{kind:'step',step:{call:string,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,detail?:import('../step-detail.mjs').StepDetail}}|{kind:'delta',text:string}|({kind:'end',outcome:'done'|'stopped'|'failed',row?:number,thought?:number}&TurnLimit)|{kind:'served',served:{provider:string,model:string}}|{kind:'asking',ask:TurnAsk}|{kind:'settled',settled:TurnSettled})} TurnEvent */

export { openTurnsOf, turnWaits };

const keyOf=connection=>`${managementAddress(connection)} ${createHash('sha256').update(String(connection.key)).digest('hex').slice(0,16)}`;

// One socket to one Engine, opened when an act first needs it and kept open: a drop opens it again after a short wait
// while a Conversation of it has a Turn open, and the next act opens it otherwise.
function linkOf(connection) {
 const key=keyOf(connection);
 let link=held.links.get(key);
 if(!link) {
  link={key,connection:{address:connection.address,key:connection.key,managementAddress:connection.managementAddress},socket:null,ready:null,calls:new Map(),next:1,byLive:new Map(),failures:0,timer:null};
  held.links.set(key,link);
 }
 return link;
}

/** The socket of a link, opened and answering requests. @returns {Promise<boolean>} */
function ready(link) {
 if(link.ready) return link.ready;
 link.ready=new Promise(resolve=>{
  let socket;
  try { socket=engineSocket(link.connection,{path:'/api/ws',search:{token:link.connection.key}}); } catch { link.ready=null; resolve(false); retry(link); return; }
  link.socket=socket;
  let opened=false;
  const late=setTimeout(()=>{ if(!opened) socket.close(); },callTime);
  socket.addEventListener('message',event=>{
   if(typeof event.data!=='string'||event.data.length>bodyLimit) return;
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
    void call(link,'client.capabilities',{server_requests:true}).then(()=>{ resolve(true); void attachAgain(link).then(back=>{ if(back) link.failures=0; else socket.close(); }); },()=>{ socket.close(); });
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
   for(const chat of link.byLive.values()) chat.attached=false;
   // A /bg's end comes on the socket that asked it: with the socket gone it would never come, so its Conversation's Turn
   // ends now and its page reads the session as it is.
   for(const task of [...(link.backgrounds?.keys()??[])]) backgroundDone(link,task);
   resolve(false);
   retry(link);
  };
  socket.addEventListener('close',closed);
  socket.addEventListener('error',()=>{ try { socket.close(); } catch { /* closed */ } closed(); });
 });
 return link.ready;
}

// A Turn the Engine runs on goes on without this socket (section 8 of the probe): the socket opens again to follow it,
// sooner first. An Engine that does not answer for about a minute ends the Turns this process followed on it, as failed:
// their pages stop waiting and read the session, which holds what the Turn did.
// A Conversation whose Turns this process follows: one open, a message waiting for its Turn, a session whose resume
// after the Engine's restart has not yet been played back (`recovering`), whose Turn the Engine may run again, or one
// whose ended Turn has not yet said which model served it (`settling`).
const following=chat=>!!(chat.turn||chat.waiting.length||chat.recovering||chat.settling);
function retry(link) {
 // A session whose Turn ended but has not yet said which model served it (`settling`) is attached again for that too.
 const open=[...link.byLive.values()].filter(chat=>following(chat)||subagentWorking(chat));
 if(!open.length||link.timer) return;
 if(link.failures>=triesMost) {
  link.failures=0;
  for(const chat of open) {
   // A message sent whose Turn had not begun is told as ended too, before the Turn open: a page may follow it by its name.
   chat.recovering=false;
   letGo(chat,'failed');
   if(chat.turn) ended(chat,'failed');
   subagentsLost(chat);
   chat.settling=null;
  }
  return;
 }
 const wait=Math.min(500*2**link.failures++,reconnectMost);
 link.timer=setTimeout(()=>{ link.timer=null; void ready(link); },wait);
 link.timer.unref?.();
}

/** One call on the link's socket and its answer. `late`, for an answer that comes after `wait`: it is handed that answer
 * if it comes within `late.wait` more, and null if it does not. @returns {Promise<any>} */
// `taken`, when given, reads the answer as its frame is taken, before the frames read with it: a promise's reader runs only
// after them (#1739).
function call(link,method,params,wait=callTime,late=/** @type {{wait:number,take:(answer:any)=>void}|null} */(null),taken=/** @type {((answer:any)=>void)|null} */(null)) {
 const socket=link.socket;
 if(!socket||socket.readyState!==1) return Promise.reject(new NotSent('socket closed'));
 const id=link.next++;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{
   link.calls.delete(id); reject(new TimedOut('timed out'));
   if(!late) return;
   const gone=setTimeout(()=>{ link.calls.delete(id); late.take(null); },late.wait); gone.unref?.();
   link.calls.set(id,{resolve:value=>{ clearTimeout(gone); late.take(value); },reject:()=>{ clearTimeout(gone); late.take(null); }});
  },wait);
  link.calls.set(id,{resolve:value=>{ clearTimeout(timer); taken?.(value); resolve(value); },reject:error=>{ clearTimeout(timer); reject(error); }});
  socket.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));
 });
}
class Refused extends Error { constructor(code,message) { super(message); this.code=code; } }
// A call sent and not answered in time: the Engine may yet do it.
class TimedOut extends Error {}
// A call never sent: the Engine did not see it.
class NotSent extends Error {}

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
  if(frame.method==='approval'||frame.method==='clarify') { if(chat?.attached) { if(chat.buffer) chat.buffer.push({request:frame}); else asked(chat,frame); } return; }
  // A request gtmworks does not answer is declined at once: the Engine's wait ends with no answer (server_requests.py).
  try { link.socket?.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,error:{code:-32601,message:'not answered by gtmworks'}})); } catch { /* closed */ }
  return;
 }
 if(frame?.method!=='event') return;
 const event=frame.params;
 // A side task's answer (/btw, /bg, #1502) comes on the session that asked it, whether or not a Turn is open there.
 // A /bg's end is the end of its Conversation's Turn (backgroundTurn): its answer is that session's, read there.
 if(event?.type==='background.complete') { backgroundDone(link,textOf(event.payload?.task_id)); return; }
 if(event?.type==='btw.complete') { sideDone(link,event.payload); return; }
 const chat=link.byLive.get(String(event?.session_id??''));
 if(!chat?.attached) return;
 if(chat.buffer) chat.buffer.push(event);
 else heard(chat,event);
}

const add=(chat,event)=>{
 chat.events.push({n:++chat.n,...event});
 if(chat.events.length>keptEvents) compact(chat);
 notify(chat);
};
// What a Turn's Steps open to while it is live (#1475) is held up to two million letters in all: each part of one is cut
// on its own (lib/step-detail.mjs), and past this a Step opens once the reply is in, read from the session, so what is
// held for opening cannot crowd out the Turn's own events. shortcut: the size is counted in letters, not bytes held;
// upgrade if a process's memory is measured short.
const detailBudget=2_000_000;
/** @param {any} chat @param {import('../step-detail.mjs').StepDetail} detail */
const budgeted=(chat,detail)=>{
 const size=[...detail.fields.map(field=>field.text),...detail.links,detail.args,detail.answer,detail.error].reduce((sum,part)=>sum+(part?.length??0),0);
 if(chat.detailed+size>detailBudget) return {};
 chat.detailed+=size;
 return {detail};
};
const notify=chat=>{ for(const listener of chat.listeners) listener(); };
// The provider and model a settled session's info names, as the `served` event of the Turn that just ended.
const servedBy=(chat,turn,info)=>{
 const provider=typeof info?.provider==='string'?info.provider.trim():''; const model=typeof info?.model==='string'?info.model.trim():'';
 if(provider&&model) add(chat,{turn,kind:'served',served:{provider,model}});
};
// Past keptEvents, each run of a reply's words in a row, and of its thinking's, becomes one event under the run's last
// number (the thinking's with its last time): a reader coming back reads the whole reply and every Step of the Turn. A run is never joined across the place a reader following now
// has taken its events to (`readers`), so a reader behind is told only words it has not read. Only a Turn of more Steps than that
// loses its oldest.
function compact(chat) {
 const kept=[]; const cursors=[...chat.readers].map(reader=>reader.seen);
 for(const event of chat.events) {
  const last=kept.at(-1);
  const joined=(event.kind==='delta'||event.kind==='thought')&&last?.kind===event.kind&&last.turn===event.turn&&!cursors.some(seen=>seen>=last.n&&seen<event.n);
  if(joined) kept[kept.length-1]={...event,text:last.text+event.text};
  else kept.push(event);
 }
 if(kept.length>keptEvents) kept.splice(0,Math.min(kept.length-keptEvents,readTo(chat,kept)));
 chat.events=kept;
}

// How many of `events` from the first every reader following now has taken (`readers`): the most that may be let go, so
// a reader away is still told what it has not read, its Turn's end among it.
function readTo(chat,events) {
 const oldest=Math.min(...[...chat.readers].map(reader=>reader.seen));
 const unread=events.findIndex(event=>event.n>oldest);
 return unread<0?events.length:unread;
}

// Whether a Conversation has a sub-agent working: its session is followed on the socket as one with a Turn open is.
const subagentWorking=chat=>[...chat.subs.values()].some(sub=>sub.state==='working');
// One event of a sub-agent, kept in its view. The Engine names how it ended (`status`): completed, else failed, or
// interrupted when its Turn's stop reached it.
function subagentHeard(chat,type,payload) {
 const id=typeof payload.subagent_id==='string'&&subagentId.test(payload.subagent_id)?payload.subagent_id:null;
 if(!id||!['subagent.spawn_requested','subagent.start','subagent.tool','subagent.complete'].includes(type)) return;
 let sub=chat.subs.get(id); const made=!sub;
 if(!sub) {
  sub={id,goal:typeof payload.goal==='string'?payload.goal.toWellFormed().slice(0,4000):'',state:'working',lines:[],count:0};
  chat.subs.set(id,sub);
  for(const [old,kept] of chat.subs) { if(chat.subs.size<=keptSubagents) break; if(kept.state!=='working') chat.subs.delete(old); }
 }
 if(type==='subagent.tool') {
  const tool=typeof payload.tool_name==='string'?payload.tool_name:'';
  if(!stepTool(tool)) return;
  sub.lines=[...sub.lines,{tool,preview:cleanPreview(payload.tool_preview)}].slice(-keptLines); sub.count++;
 } else if(type==='subagent.complete') {
  const status=String(payload.status??'');
  sub.state=status==='completed'?'done':status==='interrupted'?'stopped':'failed';
  const seconds=Number(payload.duration_seconds);
  if(Number.isFinite(seconds)&&seconds>=0) sub.seconds=Math.round(seconds);
  if(typeof payload.summary==='string'&&payload.summary.trim()) sub.summary=payload.summary.toWellFormed().trim().slice(0,2000);
  // The Turns begun so far: the Engine's Turn that answers the result is one begun after.
  if(!subagentWorking(chat)) chat.subsEndedAt=chat.turnsBegun??0;
 } else if(!made&&(type==='subagent.spawn_requested'||sub.state!=='working')) return;
 chat.subsSeen++;
 for(const listener of chat.listeners) listener();
}
// One event of a Conversation's live session, once: one the socket already took (a replay after a drop sends it again)
// is left. Only what a person reads is kept: the Turn's start, its tool calls, the reply's words and how it ended, and
// its sub-agents' views.
function heard(chat,event) {
 const seq=Number(event?.seq);
 if(Number.isSafeInteger(seq)) { if(seq<=chat.seq) return; chat.seq=seq; }
 const payload=event?.payload&&typeof event.payload==='object'?event.payload:{};
 if(typeof event?.type==='string'&&event.type.startsWith('subagent.')) { subagentHeard(chat,event.type,payload); return; }
 switch(event?.type) {
 case 'message.start':
  begin(chat);
  return;
 // The model's reasoning (#1487), as Hermes Desktop's chat reads it: streamed (`reasoning.delta`), or a whole block from
 // a provider that does not stream it (`reasoning.available`, tool_progress.py), which the Engine sends only when the
 // same reasoning was not streamed. `thinking.delta` is the Engine's status line, never the model's reasoning.
 case 'reasoning.delta': case 'reasoning.available': {
  if(!chat.turn||typeof payload.text!=='string'||!payload.text) return;
  const thinking=chat.thinking??=thinkingFrom(Date.now());
  const now=Date.now();
  // A new stretch, or a whole block, after earlier thinking is a paragraph of its own, as the session's read joins them.
  const fresh=thinking.from===null||event.type==='reasoning.available';
  thinking.from??=thinking.since; thinking.last=now;
  const block=fresh&&thinking.reasoned?`\n\n${payload.text}`:payload.text;
  thinking.reasoned=true;
  // Thinking played back after a drop came at a time the Engine does not say: the Turn's time is not known from here.
  if(chat.replaying) thinking.untimed=true;
  add(chat,{turn:chat.turn,kind:'thought',text:block,...(thinking.untimed?{}:{ms:thinking.spent+now-thinking.from})});
  return;
 }
 case 'tool.start': case 'tool.complete': {
  if(!chat.turn) return;
  const name=typeof payload.name==='string'?payload.name:'';
  const id=typeof payload.tool_id==='string'&&sessionIdLike.test(payload.tool_id)?payload.tool_id:null;
  // A tool whose name is no tool's, or one that names the Engine, is no Step (as a Run's events, lib/engine/runs.mjs).
  if(!stepTool(name)||!id) return;
  if(event.type==='tool.start') {
   if(chat.calls.has(id)) return;
   const steps=stepsOf(id,name,payload);
   chat.calls.set(id,steps);
   endThinkingStretch(chat);
   // What the Step opens to while it runs (#1475): its arguments, as tool.start gives them.
   for(const {call,tool,preview,label,args} of steps) add(chat,{turn:chat.turn,kind:'step',step:{...withLabel({call,tool,preview,state:'started'},label??null),
    ...budgeted(chat,stepDetail({tool,args,ended:false,failed:false}))}});
  } else {
   const steps=chat.calls.get(id);
   if(!steps) return;
   chat.calls.delete(id);
   endThinkingStretch(chat);
   const result=payload.result;
   // Once it ended, what it opens to holds its answer too, and how long it took (#1475).
   const seconds=typeof payload.duration_s==='number'?payload.duration_s:null;
   /** @param {HeldStep} step @param {unknown} answer @param {boolean} failed */
   const opened=(step,answer,failed)=>stepDetail({tool:step.tool,args:step.args,answer,ended:true,failed,seconds});
   // Each call a bridge call carried reads its own answer, as the session's read draws it (lib/engine/sessions.mjs).
   if(name===bridgeCall&&steps.length&&steps[0].call!==id) {
    const answers=answersInside(result,steps[0].batch,steps);
    const whole=failedWhole(result);
    steps.forEach((step,index)=>{
     const failed=whole||failedResult(step.tool,answers[index],true);
     add(chat,{turn:chat.turn,kind:'step',step:{call:step.call,tool:step.tool,preview:null,state:failed?'failed':'done',...budgeted(chat,opened(step,whole?result:answers[index],failed))}});
    });
    return;
   }
   // shortcut: the socket's tool.complete carries no failure flag; a tool whose answer is an error is read as failed.
   const failed=!!result&&typeof result==='object'&&(typeof result.error==='string'&&!!result.error||result.success===false);
   for(const step of steps) add(chat,{turn:chat.turn,kind:'step',step:{call:step.call,tool:step.tool,preview:null,state:failed?'failed':'done',...budgeted(chat,opened(step,result,failed))}});
  }
  return;
 }
 case 'message.delta':
  if(chat.turn&&typeof payload.text==='string'&&payload.text) { endThinkingStretch(chat); add(chat,{turn:chat.turn,kind:'delta',text:payload.text}); }
  return;
 case 'request.cancel': {
  // The Engine stopped waiting on a request: its time limit, a stop, or an answer from elsewhere. One this process
  // answered is settled already.
  const id=typeof payload.id==='string'?payload.id:'';
  const open=chat.requests.get(id);
  // Settled by this process's own delivery: told with what was delivered.
  if(open?.delivering&&payload.reason==='resolved') settle(chat,id,open.delivering);
  else if(open) settle(chat,id,open.ask.kind==='permission'&&payload.reason==='timeout'?{expired:true}:{closed:true});
  // One not asked here yet (held while the missed events are read) is never asked: it no longer waits.
  else if(id) noLongerWaits(chat,id);
  return;
 }
 case 'message.complete': {
  if(!chat.turn) return;
  // An interrupted turn takes the messages queued behind it with it (`_interrupt_session_turn` clears the Engine's
  // queue): they are told ended before it, so its end can name them.
  // A stop this process sent clears only the messages sent before it; one from elsewhere, all of them.
  if(payload.status==='interrupted') letGo(chat,'stopped',chat.stopping?.turn===chat.turn?chat.stopping.at:Infinity);
  // A Turn a provider's rate limit ended may be retried at its reset (#1493); it settles failed, naming no model.
  if(payload.status==='error') { chat.settling=null; failed(chat,payload); return; }
  const outcome=payload.status==='interrupted'?'stopped':'done';
  // The model that answered a finished Turn is the one its session reports as the Turn settles: the Engine moves a
  // Turn to the Fallback model on the session's agent, so the session.info sent after message.complete names the
  // provider and model that served it (docs/engine-probes/conversation-socket.md, lines 10.1 to 10.5).
  chat.settling=outcome==='done'?chat.turn:null;
  ended(chat,outcome);
  return;
 }
 case 'session.info': {
  const turn=chat.settling;
  if(!turn||payload.running!==false) return;
  chat.settling=null;
  servedBy(chat,turn,payload);
  return;
 }
 default:
 }
}
// The sub-agents still working on a session this process can no longer follow (its socket gave up, or the Conversation
// moved to another session or Engine) are let go of, views and all: the session's record (its async_delegation_complete
// row) then says how each ended.
function subagentsLost(chat) {
 let changed=false;
 for(const sub of chat.subs.values()) if(sub.state==='working') { chat.subs.delete(sub.id); changed=true; }
 if(changed) { chat.subsSeen++; for(const listener of chat.listeners) listener(); }
}
// A Turn the Engine began: named by the send it answers, in the order the sends were written, or a name of its own.
function begin(chat) {
 const turn=chat.waiting.shift()??`t-${randomUUID()}`;
 chat.settling=null;
 chat.sent.delete(turn);
 // A queued message's send was answered with no row: the Engine writes it as the Turn begins, and its history names it.
 const text=chat.queuedText.get(turn); chat.queuedText.delete(turn);
 if(text!==undefined) rowOf(chat,turn,text);
 // The events before the last Turn's start are let go, but none a reader following now has not read: a reader coming
 // back comes for the Turn open and the one before.
 const before=chat.events.findLastIndex(each=>each.kind==='turn');
 if(before>0) chat.events.splice(0,Math.min(before,readTo(chat,chat.events)));
 chat.turn=turn; chat.calls=new Map(); chat.detailed=0; chat.thinking=thinkingFrom(Date.now()); chat.turnsBegun=(chat.turnsBegun??0)+1;
 add(chat,{turn,kind:'turn'});
}
// The Steps one tool call is drawn as, each named with Hermes's own label when it sends one (#1329; v0.23.0
// tui_gateway/tool_progress.py _on_tool_start, `labels`): a direct call to a connected app or an MCP server has one, a
// built-in tool none. Hermes's bridge `tool_call` is one Step for each call it carries, drawn, previewed and labelled as
// the session's read draws them (lib/engine/sessions.mjs), so a Step reads the same live and once the reply is in. The
// raw preview stays beside the label: it is what opening the Step shows.
/** @typedef {{call:string,tool:string,preview:string|null,label?:string,position:number,batch:boolean,args:unknown}} HeldStep */
/** @param {string} id @param {string} name @param {any} payload @returns {HeldStep[]} */
function stepsOf(id,name,payload) {
 const labels=Array.isArray(payload.labels)?payload.labels:[];
 /** @param {number} at @param {string} tool */
 const labelAt=(at,tool)=>labels[at]?.name===tool?labelText(labels[at]):null;
 if(name===bridgeCall) {
  const inside=callsInside(payload.args); const batch=connectorCall.test(inside[0]?.tool??'');
  return inside.filter(one=>stepTool(one.tool)&&!bridgeTools.has(one.tool))
   .map(one=>withLabel({call:`${id}:${one.position}`,tool:one.tool,preview:previewOf(one.args,one.tool),position:one.position,batch,args:one.args},labelAt(one.position,one.tool)));
 }
 return [withLabel({call:id,tool:name,preview:cleanPreview(payload.context),position:0,batch:false,args:payload.args},labels.length===1?labelAt(0,name):null)];
}
/** @template T @param {T} step @param {string|null} label @returns {T&{label?:string}} */
const withLabel=(step,label)=>label?{...step,label}:step;
// How long a Turn thinks (#1487), measured here as the Engine sends it, since the Engine says it nowhere: each stretch of
// thinking runs from the Turn's last other event (its start, a Step's start or end, the reply's words) to its last words
// of thought, and a Turn's time is the sum of its stretches. Writing the reply and running a Step are not thinking.
const thinkingFrom=since=>({since,from:/** @type {number|null} */(null),last:0,spent:0,reasoned:false,untimed:false});
// A stretch of thinking ends at the Turn's next other event, which starts the next stretch's clock.
function endThinkingStretch(chat) {
 const thinking=chat.thinking; if(!thinking) return;
 if(thinking.from!==null) { thinking.spent+=thinking.last-thinking.from; thinking.from=null; }
 thinking.since=Date.now();
}
// The end names the Engine's row of the message the Turn answered, when its send was told it (`rows`), why it did not
// finish: the Engine's restart cut it, or a provider's rate limit (`limit`), and how long the Turn thought, when it did.
/** @param {any} chat @param {'done'|'stopped'|'failed'} outcome @param {TurnLimit} [limit] @param {number} [row] */
function ended(chat,outcome,limit,row) {
 // A request still open when its Turn ends no longer waits: it is told closed before the end. One whose delivery was
 // on its way when the Turn went on to finish was taken: the Engine waited on nothing else. A Turn stopped or failed
 // says no such thing, so its request is closed, not answered.
 for(const [id,open] of [...chat.requests]) settle(chat,id,outcome==='done'&&open.delivering?open.delivering:{closed:true});
 endThinkingStretch(chat);
 const turn=chat.turn; const thinking=chat.thinking;
 chat.turn=null; chat.calls=new Map(); chat.stopping=null; chat.thinking=null;
 endOf(chat,turn,outcome,limit,row??chat.rows.get(turn),thinking?.reasoned&&!thinking.untimed?thinking.spent:undefined);
}
/** @param {any} chat @param {string} turn @param {'done'|'stopped'|'failed'} outcome @param {TurnLimit} [limit] @param {number} [row] @param {number} [thoughtMs] */
const endOf=(chat,turn,outcome,limit={},row=chat.rows.get(turn),thoughtMs=undefined)=>{
 chat.rows.delete(turn); chat.sent.delete(turn); chat.queuedText.delete(turn); chat.retries.delete(turn); chat.images.delete(turn);
 add(chat,{turn,kind:'end',outcome,...(row!==undefined?{row}:{}),...limit,...(thoughtMs!==undefined?{thought:thoughtMs}:{})});
};

// A Turn the Engine ended on an error. One a provider's rate limit ended, with a reset still ahead and the person's row
// known (the end's persisted_turn names it, else its send did), has its retry scheduled then; its end says both, and names
// that row, which the send's answer may not have told yet when the Turn ends at once.
function failed(chat,payload) {
 const surface=payload.error_surface&&typeof payload.error_surface==='object'?payload.error_surface:{};
 if(!rateLimits.has(surface.code)) { ended(chat,'failed'); return; }
 const resets=Number(surface.resets_at);
 const resetsAt=Number.isFinite(resets)&&resets>0?Math.round(resets*1000):undefined;
 const named=Number(payload.persisted_turn?.user_row_id);
 const row=Number.isSafeInteger(named)&&named>0?named:chat.rows.get(chat.turn);
 const wait=resetsAt===undefined?0:resetsAt-Date.now();
 // A message queued behind it runs next: the retry would no longer answer the last message. A retry a rate limit ended
 // again is not retried once more: the person sends it again, or not.
 const again=chat.retries.delete(chat.turn);
 if(row===undefined||wait<=0||wait>retryMost||chat.waiting.length||again) { ended(chat,'failed',{cause:'rateLimit',...(resetsAt!==undefined?{resetsAt}:{})},row); return; }
 // The images the failed try went with go with the retry too: the Engine handed them to that submit only.
 const retry={turn:`t-${randomUUID()}`,at:/** @type {number} */(resetsAt),row,images:chat.images.get(chat.turn)??[],timer:/** @type {any} */(null)};
 // Fired on the chat that holds the Conversation then: one opened again on another link carries the retry (openOnce).
 retry.timer=setTimeout(()=>{ const now=chatOf(chat.conversation); if(now) void fire(now,retry); },wait); retry.timer.unref?.();
 chat.retry=retry;
 ended(chat,'failed',{cause:'rateLimit',resetsAt,retry:{turn:retry.turn,at:retry.at}},row);
}
// An image staged on the Engine (image.attach_bytes, or image.attach by its path): an answer late on an open socket names
// an image the Engine staged all the same, so it is waited for and let go before the failure is told; a call that failed
// otherwise lets go of the path it named, if any. @param {any} link @param {string} live @param {string} method
// @param {object} params @param {number} wait @param {string} [known]
async function stageImage(link,live,method,params,wait,known) {
 /** @type {(answer:any)=>void} */
 let take=()=>{}; const arrived=new Promise(resolve=>{ take=resolve; });
 return call(link,method,{session_id:live,...params},wait,{wait:lateWait,take}).catch(async error=>{
  const late=error instanceof TimedOut?await arrived:null;
  const path=typeof late?.path==='string'&&late.path?late.path:known;
  if(path&&!(error instanceof NotSent)) await call(link,'image.detach',{session_id:live,path}).catch(()=>{});
  throw error;
 });
}
// The Conversation's submits one at a time (#1501): a retry stages its images again and submits under it, and a send
// waits for it, so a send never takes the images a retry let go of. @param {any} chat @param {()=>Promise<any>} run
function oneSubmit(chat,run) { const next=(chat.submitting??Promise.resolve()).then(run,run); chat.submitting=next.catch(()=>{}); return next; }
// The images staged on the Engine for the next submit, named as the given send's Turn (#1501), so a rate limit's retry
// stages them again. Only a send takes them: a Skill's or /plan's message is sent with sendTurn too, and a Turn that begins
// on its own (a queued one) never takes images staged for a later message. @param {any} chat @param {string} turn
function tookImages(chat,turn) { if(chat.staged.length) { chat.images.set(turn,chat.staged); chat.staged=[]; } }
// Images a retry staged again and did not send, let go so the next send does not take them. @param {any} chat @param {string[]} paths
async function letGoOf(chat,paths) { for(const path of paths) await call(chat.link,'image.detach',{session_id:chat.live,path}).catch(()=>{}); }
// The files staged before a message the Engine took (or may have) are that message's: the same file staged again later is
// written again, as that later message's own copy. @param {any} chat
function sentFiles(chat) { chat.unsentFiles.clear(); }
// A scheduled retry let go before it was sent: by Stop, or by a message sent meanwhile. Its name ends stopped.
function cancelRetry(chat) {
 const retry=chat.retry; if(!retry) return false;
 clearTimeout(retry.timer); chat.retry=null;
 endOf(chat,retry.turn,'stopped',{cause:'rateLimit',resetsAt:retry.at},retry.row);
 return true;
}
/** The Conversation's scheduled retry let go before a message stages an image (#1501): the image goes with the session's
 * next prompt.submit, which a retry fired meanwhile would be. True when one was let go. @param {{conversation:string}} held */
export const letRetryGo=({conversation})=>{ const chat=chatOf(conversation); return chat?cancelRetry(chat):false; };
// A send whose answer was lost (the socket dropped, or no answer in time): the Engine may have taken it, and a message
// sent again would run twice, as the socket's submit carries no key. It is taken as started; its name waits for the
// Turn's start, which the socket plays back once it opens again, and is let go if no Turn begins by then. While a Turn
// runs, the Engine's queue may still hold it: it is let go only once no Turn has run for that long.
function answerLost(chat,turn,end={}) {
 const forget=()=>{
  if(!chat.waiting.includes(turn)) return;
  if(chat.turn) { setTimeout(forget,uncertainWait).unref?.(); return; }
  chat.waiting=chat.waiting.filter(each=>each!==turn); chat.sent.delete(turn); chat.queuedText.delete(turn); chat.retries.delete(turn);
  add(chat,{turn,kind:'end',outcome:'failed',...end});
 };
 setTimeout(forget,uncertainWait).unref?.();
}
// The retry sent at the reset: the person's words read back from the session by their row, the session cut before that
// row (with the consent to cut to nothing when it is the session's first message) and the words sent again as a Turn
// named by the retry. It stays the Conversation's scheduled retry until the cut is sent, so a Cancel or a new send while
// it reads the session lets it go and nothing is cut. A session that no longer holds the row, an Engine that refuses, or
// one not reached ends it failed.
async function fire(chat,retry) {
 const {turn,row}=retry;
 const current=()=>chat.retry===retry;
 const give=()=>{
  if(current()) chat.retry=null;
  else if(chat.waiting.includes(turn)) chat.waiting=chat.waiting.filter(each=>each!==turn);
  else return;
  // The person's row is still the session's: nothing was cut, and the page offers it again by that row.
  endOf(chat,turn,'failed',{cause:'rateLimit',resetsAt:retry.at},row);
 };
 try {
  if(!current()) return;
  if(!chat.attached||!chat.link.socket) {
   if(!await ready(chat.link)) { give(); return; }
   while(chat.attaching) await chat.attaching.catch(()=>{});
   if(!current()) return;
   if(!chat.attached) await attaching(chat,attach(chat.link,chat));
  }
  if(!current()) return;
  const history=await call(chat.link,'session.history',{session_id:chat.live});
  if(!current()) return;
  const messages=Array.isArray(history?.messages)?history.messages:[];
  const at=messages.findIndex(message=>message?.role==='user'&&Number(message.row_id)===row);
  // The cut takes every row after the person's: a message the session gained since (a Run on it, another client) is not
  // the retry's to take, and the person sends theirs again, or not.
  if(at<0||typeof messages[at].text!=='string'||messages.slice(at+1).some(message=>message?.role==='user')) { give(); return; }
  // The row ends in the `@image:` lines the Engine wrote for the images it carried (probe line 18.18): those are staged
  // again below and written again by the Engine, so the words go without them.
  const words=withoutImages(messages[at].text,retry.images);
  const first=!messages.slice(0,at).some(message=>message?.role==='user');
  // The images the failed try carried are staged again by their path on the Engine (image.attach), and the retry
  // submitted, while no other submit of the Conversation goes: a send meanwhile lets the retry go and waits for it to let
  // its images go (letRetryGo, oneSubmit), so it never takes them.
  const answer=await oneSubmit(chat,async()=>{
   /** @type {string[]} */
   const restaged=[];
   for(const path of retry.images) {
    if(!current()) break;
    const staged=await stageImage(chat.link,chat.live,'image.attach',{path},callTime,path).catch(()=>null);
    if(staged?.attached!==true) { await letGoOf(chat,restaged); give(); return null; }
    restaged.push(path);
   }
   if(!current()) { await letGoOf(chat,restaged); return null; }
   // Sent in the same tick as it stops being the scheduled retry: a send after it reaches the Engine after the cut.
   // Its words kept by name as a queued send's are: its Turn's start reads the new row by them, its answer lost or not.
   chat.retry=null; chat.waiting.push(turn); chat.sent.set(turn,++written); chat.retries.add(turn); chat.queuedText.set(turn,{text:words,images:restaged.length>0});
   if(restaged.length) chat.images.set(turn,restaged);
   try { return {sent:await call(chat.link,'prompt.submit',{session_id:chat.live,text:words,truncate_before_row_id:row,confirm_truncate:true,...(first?{confirm_empty_truncate:true}:{})})}; }
   catch(error) {
    // Refused or never sent: nothing runs, and the images it staged again are let go so the next message goes without
    // them. Sent and its answer lost: the Engine may run it, as a send's.
    if(error instanceof NotSent||error instanceof Refused) { await letGoOf(chat,restaged); give(); } else answerLost(chat,turn,{cause:'rateLimit',resetsAt:retry.at});
    return null;
   }
  });
  if(!answer) return;
  const again=Number(answer.sent?.user_row_id);
  if(Number.isSafeInteger(again)&&again>0&&(chat.waiting.includes(turn)||chat.turn===turn)) chat.rows.set(turn,again);
 } catch { give(); }
}
// The Turns named by sends the Engine has not begun, ended: it will never begin them, so a page following one stops
// waiting and reads the session.
// The Engine's row of a queued message, read from the session's history as its Turn begins: the newest of the person's
// messages with its words. Asked on the socket before any stop of that Turn is sent, so it is answered before the
// stopped Turn's end comes, and read as its answer is taken, as the end may come in the same read (#1739); one that ends
// on its own first goes without it.
// A row is the message sent when it holds its words exactly, or, for a message that carried images, those words and then
// only the `@image:` lines the Engine writes after them (probe line 18.18).
const imageLine=new RegExp(`^@image:${referencePattern}$`);
/** A row's words without the `@image:` lines after them that name the given staged images. @param {string} row @param {string[]} images */
function withoutImages(row,images) {
 const lines=row.split('\n');
 while(lines.length>1) {
  const line=imageLine.exec(/** @type {string} */(lines.at(-1)));
  if(!line||!images.includes(referenceValue(line[1]))) break;
  lines.pop();
 }
 return lines.join('\n');
}
/** @param {string} row @param {string} text */
const sentAs=(row,{text,images})=>row===text||images&&row.startsWith(`${text}\n`)&&row.slice(text.length+1).split('\n').every(line=>imageLine.test(line));
/** @param {any} chat @param {string} turn @param {{text:string,images:boolean}} queued */
function rowOf(chat,turn,queued) {
 const named=/** @param {any} history */history=>{
  const messages=Array.isArray(history?.messages)?history.messages:[];
  const row=Number(messages.findLast(message=>message?.role==='user'&&typeof message.text==='string'&&sentAs(message.text,queued))?.row_id);
  if(Number.isSafeInteger(row)&&row>0&&chat.turn===turn) chat.rows.set(turn,row);
 };
 call(chat.link,'session.history',{session_id:chat.live},callTime,null,named).catch(()=>{});
}
// With `before`, only the sends written to the socket before that point (`written`) are let go: one written after the
// Engine's stop reaches it after the stop, which did not clear it, and it runs.
const letGo=(chat,outcome,before=Infinity,cause=undefined)=>{
 const gone=chat.waiting.filter(turn=>(chat.sent.get(turn)??0)<before);
 chat.waiting=chat.waiting.filter(turn=>!gone.includes(turn));
 for(const turn of gone) endOf(chat,turn,outcome,cause?{cause}:{});
};
// The live session this process followed is gone from the Engine: the messages waiting in its queue went with it, and
// the Turn open did not finish. `restarted` when the Engine's process restarted (a new replay epoch).
const cut=(chat,cause)=>{
 letGo(chat,'failed',Infinity,cause);
 if(chat.turn) ended(chat,'failed',cause?{cause}:undefined);
 // Its sub-agents went with it (#1488): the session's record says how each ended.
 subagentsLost(chat);
};
// A session resumed as `live`: another live session than the one followed, or the same Engine numbering its events anew
// (a new replay epoch: its process restarted), ends what this process followed of it, before any event of the new one is
// taken (a cut turn the Engine runs again is a Turn of its own), and its events are counted from the first.
function rebound(link,chat,live) {
 const restarted=!!chat.epoch&&!!link.epoch&&chat.epoch!==link.epoch;
 if(chat.live&&(live!==chat.live||restarted)) cut(chat,restarted?'restarted':undefined);
 if(live!==chat.live||restarted) chat.seq=0;
}
// Whether a resume's answer says the Engine runs a Turn on the session now. A cut turn it runs again on its own
// (`auto_continue`) begins after the answer, with a start of its own, so is not one.
const lostStart=answer=>(answer?.info?.running===true||answer?.running===true)&&!answer?.auto_continue;
// The order sends and stops are written to the socket in, which is the order the Engine takes them in.
let written=0;

const text=value=>typeof value==='string'?value:'';
/** @type {TurnChoice[]} */
const permissionChoices=['once','session','always','deny'];
/** A request of the Engine as gtmworks reads it, or null for one nobody could answer here. @returns {TurnAsk|null} */
function askOf(method,params) {
 if(method==='clarify') {
  const parts=(Array.isArray(params?.questions)?params.questions:[]).slice(0,5).flatMap(part=>{
   const qid=text(part?.qid); const choices=Array.isArray(part?.choices)&&part.choices.every(choice=>typeof choice==='string')?part.choices:[];
   return qid&&/^[\w-]{1,64}$/.test(qid)&&text(part?.question).trim()?[{qid,text:text(part.question),choices,multiple:part?.multi_select===true}]:[];
  });
  return parts.length?{id:'',kind:'question',parts}:null;
 }
 const offered=Array.isArray(params?.choices)?params.choices:[];
 const choices=permissionChoices.filter(choice=>offered.includes(choice));
 // A request without once and deny, or with nothing to show, is not one a person can answer: its time limit refuses it.
 if(!choices.includes('once')||!choices.includes('deny')||!text(params?.request_id)||!text(params?.description).trim()&&!text(params?.command).trim()) return null;
 const keys=[...new Set([...(Array.isArray(params?.pattern_keys)?params.pattern_keys:[]),params?.pattern_key].filter(key=>typeof key==='string'&&key))];
 return {id:'',kind:'permission',description:text(params.description),command:text(params.command),choices,keys};
}
// A request of the Engine the Turn now waits on, told once.
function asked(chat,frame) {
 const id=String(frame?.id??'');
 if(!/^[\w@-]{1,120}$/.test(id)||chat.requests.has(id)||chat.settledRequests.has(id)||!chat.turn) return;
 const ask=askOf(frame.method,frame.params);
 if(!ask) return;
 ask.id=id;
 chat.requests.set(id,{ask,turn:chat.turn,claimed:false,delivering:null,approval:text(frame.params?.request_id)});
 add(chat,{turn:chat.turn,kind:'asking',ask});
}
// A request that no longer waits, kept so it is never asked again (the last 200).
function noLongerWaits(chat,id) {
 chat.settledRequests.add(id);
 if(chat.settledRequests.size>200) chat.settledRequests.delete(chat.settledRequests.values().next().value);
}
// A request settled, told once: with the answers or the choice this process delivered, or as no longer waited on.
function settle(chat,id,how) {
 const open=chat.requests.get(id); if(!open) return;
 chat.requests.delete(id); noLongerWaits(chat,id);
 add(chat,{turn:open.turn,kind:'settled',settled:/** @type {TurnSettled} */({id,kind:open.ask.kind,...how})});
}

// After the socket opened again: each Conversation of this Engine with a Turn open is resumed on it (the same live
// session, section 8 of the probe) and given the events it missed, by sequence number.
// A session the Engine refuses to resume (it no longer holds it: deleted, or its profile removed) ends its Turns as
// failed, that Conversation alone: the socket stays open for the others, whose sends would fail while it was tried again.
async function attachAgain(link) {
 for(const chat of [...link.byLive.values()]) {
  const idle=()=>!following(chat)&&!subagentWorking(chat);
  if(chat.attached||idle()) continue;
  if(chat.attaching) { await chat.attaching.catch(()=>{}); if(chat.attached||idle()) continue; }
  // A session attached again only to learn which model served its ended Turn holds up no other: one whose playback
  // fails goes without that model (its Turn names none), and the others are attached all the same.
  const settlingOnly=!chat.turn&&!chat.waiting.length&&!chat.recovering&&!subagentWorking(chat);
  const back=await attaching(chat,attach(link,chat)).then(()=>true,error=>error instanceof Refused?'refused':false);
  if(!back&&settlingOnly&&!chat.turn&&!chat.waiting.length) { chat.attached=false; chat.settling=null; continue; }
  if(back==='refused') {
   chat.attached=false; chat.recovering=false;
   if(link.byLive.get(chat.live)===chat) link.byLive.delete(chat.live);
   letGo(chat,'failed');
   if(chat.turn) ended(chat,'failed');
   subagentsLost(chat);
   continue;
  }
  if(!back) { chat.attached=false; return false; }
 }
 return true;
}
// The attach a session has in flight, kept on it until it settles.
function attaching(chat,work) {
 chat.attaching=work;
 const done=()=>{ if(chat.attaching===work) chat.attaching=null; };
 work.then(done,done);
 return work;
}
async function attach(link,chat) {
 const resumed=await call(link,'session.resume',{session_id:chat.stored,profile:chat.profile});
 const live=String(resumed?.session_id??'');
 // Followed until its playback is taken, though the Engine's restart ends what it held: a playback that fails is asked
 // again on the next try, and the Turn the Engine runs again is followed then.
 chat.recovering=true;
 rebound(link,chat,live);
 chat.buffer=[];
 bind(link,chat,live);
 const open=chat.turn; const settled=chat.settling;
 await catchUp(link,chat,lostStart(resumed));
 chat.recovering=false;
 // A Turn whose end the Engine no longer plays back (its ring moved past it) has ended all the same: the session holds
 // its record, which the page reads at the end. Only the Turn open before the playback: one the playback began started
 // after the session was resumed not running, and runs on.
 // The resumed info is that settled session's, so it names the model that served the Turn, as its settled
 // session.info would have (a Fallback move is logged from it).
 if(resumed?.info?.running===false&&open&&chat.turn===open) { letGo(chat,'done'); ended(chat,'done'); servedBy(chat,open,resumed.info); }
 // A Turn that ended before the socket dropped, whose settled session.info never came: the resumed info names its model.
 // Only while no later Turn ended in the playback: the resumed info, read before it, may then be either Turn's.
 else if(resumed?.info?.running===false&&settled&&chat.settling===settled) { chat.settling=null; servedBy(chat,settled,resumed.info); }
}
// The events a session's live socket sent while its missed ones were asked for are held (`buffer`) and taken with them,
// in the Engine's order: one taken first would make the missed ones before it look already seen.
// An ask that fails takes none of them, for they would move the count past the missed ones: the session is let go from
// the socket, and the next attach asks again from the same number.
// The requests the Engine still waits on are played back with them (`open_requests`): open from here on, and answered
// on this socket.
// `runs`: the Engine runs a Turn on the session now. One whose start the playback no longer holds is begun before it.
async function catchUp(link,chat,runs=false) {
 let missed;
 try { missed=await call(link,'session.events.since',{session_id:chat.live,last_seen:chat.seq}); }
 catch(error) { chat.buffer=null; chat.attached=false; throw new Error('catch-up failed',{cause:error}); }
 const buffered=chat.buffer??[];
 const all=[...(Array.isArray(missed?.events)?missed.events:[]),...buffered.filter(event=>!event?.request)].sort((a,b)=>(Number(a?.seq)||0)-(Number(b?.seq)||0));
 chat.buffer=null;
 // A Turn begun before this process saw its start thought for a time it cannot know (#1487).
 if(runs&&!chat.turn&&!all.some(event=>event?.type==='message.start')) { begin(chat); chat.thinking.untimed=true; }
 chat.replaying=true;
 try { for(const event of all) heard(chat,event); } finally { chat.replaying=false; }
 // The requests still waiting, the ones written while this socket was away among them (`open_requests`), and those
 // that came while the missed events were asked for.
 const waiting=[...(Array.isArray(missed?.open_requests)?missed.open_requests:[]),...buffered.flatMap(event=>event?.request?[event.request]:[])];
 for(const request of waiting) if(request?.method==='approval'||request?.method==='clarify') asked(chat,request);
}
function bind(link,chat,live) {
 if(chat.live&&link.byLive.get(chat.live)===chat) link.byLive.delete(chat.live);
 chat.live=live; chat.attached=true; chat.epoch=link.epoch;
 link.byLive.set(live,chat);
}

function chatOf(conversation) { return held.chats.get(conversation)??null; }

// The Conversation kept as the newest, and the oldest let go past keptChats while they have no Turn open and no reader.
function keep(conversation,chat) {
 held.chats.delete(conversation); held.chats.set(conversation,chat);
 for(const [id,old] of held.chats) {
  if(held.chats.size<=keptChats) return;
  if(following(old)||subagentWorking(old)||old.background||old.retry||old.listeners.size||old.readers.size) continue;
  held.chats.delete(id); held.of.delete(id);
  if(old.link.byLive.get(old.live)===old) old.link.byLive.delete(old.live);
 }
}

/**
 * A Conversation's session on its Engine, made ready for a Turn: the stored session `session` resumed on the socket, a
 * session a Run made included, or, where the Engine holds no such session (a Conversation whose first Turn this is), a
 * new session made for it, whose stored id is answered (`made`). Kept open on the socket from here on. With `resumeOnly`
 * (a Turn the Engine runs, recovered; an act on one of its messages, a reaction, #1492), a session the Engine refuses is
 * `missing`, and none is made in its place.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * A Conversation started in a project (`project`, the Engine's own id of one of this profile's projects, #1497) has its
 * session made in the project's folder, where the Agent then works; one whose project the Engine no longer holds, or
 * holds outside the Agent's own work folder, is not opened (`noProject`). A session already made keeps its folder.
 * `of` names the Company and the Agent the Conversation is with, so an Agent's face reads its Turns (`openTurnsOf`).
 * @param {{conversation:string,session:string|null,resumeOnly?:boolean,of?:{company:string,agent:string},project?:string|null}} open
 * @returns {Promise<{state:'open',session:string,made:boolean}|{state:'missing'|'unreachable'|'noProject'}>}
 */
export async function openTurns(connection,{conversation,session,resumeOnly=false,of,project=null}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(of) held.of.set(conversation,{company:of.company,agent:of.agent});
 // One open at a time for a Conversation: two tabs sending at once share one session and one record of its events.
 const before=held.opening.get(conversation)??Promise.resolve();
 const now=before.then(()=>openOnce(connection,{conversation,session,resumeOnly,project}));
 const settled=now.catch(()=>{});
 held.opening.set(conversation,settled);
 void settled.then(()=>{ if(held.opening.get(conversation)===settled) held.opening.delete(conversation); });
 return now;
}
/** @returns {Promise<{state:'open',session:string,made:boolean}|{state:'missing'|'unreachable'|'noProject'}>} */
// A Conversation as this process holds it on a link, before its session is open; what a chat held on another link already
// had (its events, retry, rows, readers and sub-agents) is carried over (`known`).
/** @param {string} conversation @param {any} link @param {string} profile @param {any} [known] */
const newChat=(conversation,link,profile,known=undefined)=>({conversation,link,profile,stored:'',live:'',epoch:null,attached:false,recovering:false,seq:0,n:known?.n??0,events:known?.events??[],
 turn:null,settling:null,waiting:[],staged:[],images:new Map(),retry:known?.retry??null,retries:known?.retries??new Set(),sent:new Map(),queuedText:new Map(),stopping:null,unsentFiles:new Map(),calls:new Map(),detailed:0,requests:new Map(),settledRequests:new Set(),rows:known?.rows??new Map(),buffer:null,attaching:null,listeners:known?.listeners??new Set(),readers:known?.readers??new Set(),
 subs:known?.subs??new Map(),subsSeen:known?.subsSeen??0,turnsBegun:known?.turnsBegun??0,subsEndedAt:known?.subsEndedAt??0});

async function openOnce(connection,{conversation,session,resumeOnly,project}) {
 const link=linkOf(connection);
 const known=chatOf(conversation);
 if(known&&known.link===link&&known.attached&&link.socket&&(!session||known.stored===session)) { keep(conversation,known); return {state:'open',session:known.stored,made:false}; }
 if(!await ready(link)) return {state:'unreachable'};
 const chat=known&&known.link===link?known:newChat(conversation,link,connection.profile,known);
 chat.profile=connection.profile;
 // A sub-agent's view belongs to the session and the Engine it came on: one still working on another is let go.
 if(known&&known.link!==link) { subagentsLost(chat); chat.moved=true; }
 // One attach at a time for a session: one the socket's return began (attachAgain) is waited for, and is this open when
 // it holds the session asked for; two at once would each ask what was missed, and share what the socket sent meanwhile.
 while(chat.attaching) {
  await chat.attaching.catch(()=>{});
  if(chat.attached&&link.socket&&(!session||chat.stored===session)) { keep(conversation,chat); return {state:'open',session:chat.stored,made:false}; }
 }
 return await attaching(chat,openOn(link,connection,{conversation,session,resumeOnly,project,chat}));
}
/** @returns {Promise<{state:'open',session:string,made:boolean}|{state:'missing'|'unreachable'|'noProject'}>} */
async function openOn(link,connection,{conversation,session,resumeOnly,project,chat}) {
 try {
  let made=false; let answer=null;
  if(session) {
   try { answer=await call(link,'session.resume',{session_id:session,profile:connection.profile}); }
   catch(error) { if(!(error instanceof Refused&&error.code===4007)) throw error; }
  }
  if(!answer&&resumeOnly) return {state:'missing'};
  if(!answer) {
   // The project's folder is read from the Engine now, not taken from the page: one deleted since, or outside the Agent's
   // own work folder, opens nothing.
   let cwd=null;
   if(project) {
    const found=await call(link,'projects.get',{profile:connection.profile,id:project}).catch(error=>{ if(error instanceof Refused&&error.code===5062) return null; throw error; });
    cwd=ownFolder(connection.profile,found?.project)?.path??null;
    if(!cwd) return {state:'noProject'};
   }
   answer=await call(link,'session.create',{profile:connection.profile,idempotency_key:`gtmworks:${conversation}`,...(cwd?{cwd,cwd_explicit:true}:{})});
   made=true;
  }
  const live=String(answer?.session_id??''); const stored=String(answer?.stored_session_id??answer?.resumed??session??'');
  if(!sessionIdLike.test(live)||!sessionIdLike.test(stored)) return {state:'unreachable'};
  // A live session's events are numbered from its start: the same live session goes on from the last one taken, unless
  // the Engine restarted since, which ends what this process followed of it.
  rebound(link,chat,live);
  if(chat.stored&&chat.stored!==stored) subagentsLost(chat);
  chat.stored=stored;
  // A Turn the Engine still runs on this session (one this process did not see begin, a process of gtmworks started
  // since included) is followed from its first event the Engine keeps; one it runs again after its restart, too.
  const running=answer?.info?.running===true||answer?.running===true||!!answer?.auto_continue;
  if(running) chat.buffer=[];
  bind(link,chat,live);
  if(running) await catchUp(link,chat,lostStart(answer));
  keep(conversation,chat);
  // A Conversation that moved to another Engine is read from here on: its readers are told now it is the one held.
  if(chat.moved) { chat.moved=false; for(const listener of chat.listeners) listener(); }
  return {state:'open',session:stored,made};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===4064?'missing':'unreachable'};
 }
}

/**
 * A person's message as the Conversation's next Turn, on the session `openTurns` opened. While a Turn runs, the Engine
 * queues it and runs it after (`queued`). `turn` names the Turn it starts, as the events name it. The images staged on
 * the session for it (attachReference) go with it, a queued one included: the Engine claims them at the send.
 * @param {{conversation:string,text:string}} sent
 * The Engine's row of the message is answered (`row`) when it wrote one at once.
 * @returns {Promise<{state:'started'|'queued',turn:string,row?:number}|{state:'notOpen'|'unreachable'}>}
 */
export async function sendTurn({conversation,text}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 // A retry waiting for its reset no longer answers the last message: it is let go, and this message runs now, once a
 // retry staging its images again has let them go.
 cancelRetry(chat);
 return oneSubmit(chat,()=>submitTurn(chat,text));
}
/** @param {any} chat @param {string} text */
async function submitTurn(chat,text) {
 if(!chat.attached||!chat.link.socket) return {state:'notOpen'};
 const turn=`t-${randomUUID()}`;
 // Named before it is sent: the Turn's first event may come before the answer. The images staged go with it.
 chat.waiting.push(turn); chat.sent.set(turn,++written); tookImages(chat,turn);
 try {
  const answer=await call(chat.link,'prompt.submit',{session_id:chat.live,text,queued:true});
  sentFiles(chat);
  const row=Number(answer?.user_row_id);
  if(!Number.isSafeInteger(row)||row<=0) {
   if(answer?.status==='queued'&&chat.waiting.includes(turn)) chat.queuedText.set(turn,{text,images:chat.images.has(turn)});
   return {state:answer?.status==='queued'?'queued':'started',turn};
  }
  // Kept until the Turn ends, unless the Turn ended before this answer came.
  if(chat.waiting.includes(turn)||chat.turn===turn) chat.rows.set(turn,row);
  return {state:answer?.status==='queued'?'queued':'started',turn,row};
 } catch(error) {
  // Never sent, or refused by the Engine: nothing was started, and the same message may be sent again.
  if(error instanceof NotSent||error instanceof Refused) { chat.waiting=chat.waiting.filter(each=>each!==turn); chat.sent.delete(turn); chat.queuedText.delete(turn); return {state:'unreachable'}; }
  sentFiles(chat);
  answerLost(chat,turn);
  return {state:'started',turn};
 }
}

/** The Conversation's running Turn stopped with the Engine's own stop. A stop that names its Turn (`turn`) stops only
 * that one: the Engine's stop takes whichever Turn runs now, so a Turn that ended while the stop was on its way leaves the
 * one begun since running. @param {{conversation:string,turn?:string}} stop
 * @returns {Promise<'stopped'|'notRunning'|'unreachable'>} */
export async function stopTurn({conversation,turn}) {
 const chat=chatOf(conversation);
 // A retry waiting for its reset is the open Turn until it is sent: its stop is its Cancel, and nothing reaches the Engine.
 if(chat?.retry&&!chat.turn&&!chat.waiting.length&&(turn===undefined||turn===chat.retry.turn)) return cancelRetry(chat)?'stopped':'notRunning';
 if(!chat?.turn||turn!==undefined&&chat.turn!==turn) return 'notRunning';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const stopping={turn:chat.turn,at:++written};
 chat.stopping=stopping;
 // Kept until the stopped Turn ends (`ended`), whichever of the stop's answer and the Turn's end comes first.
 try { await call(chat.link,'session.interrupt',{session_id:chat.live}); }
 catch { if(chat.stopping===stopping) chat.stopping=null; return 'unreachable'; }
 // The Engine lets go of the messages queued behind the Turn with it (`_interrupt_session_turn` clears its queue), those
 // sent before the stop.
 letGo(chat,'stopped',stopping.at);
 return 'stopped';
}

/** The request of the Engine the Conversation's Turn `turn` waits on, by its id, as this process keeps it; null when it
 * waits on no such request. @param {{conversation:string,turn:string,request:string}} which @returns {TurnAsk|null} */
export const askedTurn=({conversation,turn,request})=>{
 const open=chatOf(conversation)?.requests.get(request);
 return open&&open.turn===turn?open.ask:null;
};

/** The answer to the Engine's question the Turn waits on: one per part, in its order, each the words, the choices picked
 * (several, on a part that takes several) or null for a part skipped. Every part is locked in order, as Hermes Desktop's
 * Confirm does, so the last lock, which settles the question, never lands without an earlier one. One delivery at a
 * time: a second (another tab's) is `taken`. A lock that fails leaves the question open, and a delivery asked again
 * locks every part once more, which the Engine takes in place. A lock sent whose answer is lost may have landed: its
 * answers stay the ones on their way, so the Engine's word that it settled (`request.cancel`, resolved) settles it with
 * them; only a call never sent drops them.
 * @param {{conversation:string,turn:string,request:string,answers:(string|string[]|null)[]}} answer
 * @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function answerTurn({conversation,turn,request,answers}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='question'||answers.length!==open.ask.parts.length) return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const before=open.delivering; let locks=0;
 open.claimed=true; open.delivering={answers};
 try {
  for(const [at,part] of open.ask.parts.entries()) {
   const given=answers[at];
   // Several picks go as one JSON list of their words, as Hermes Desktop sends them (store/clarify.ts).
   const answer=Array.isArray(given)?JSON.stringify(given):given;
   const locked=await call(chat.link,'clarify.lock',{request_id:request,question_id:part.qid,answer});
   locks++;
   // Expired after an earlier delivery whose answer was lost: that one settled it.
   if(locked?.status==='expired') { settle(chat,request,before??{closed:true}); return 'gone'; }
  }
 } catch(error) { open.claimed=false; if(error instanceof NotSent&&!locks) open.delivering=before; return 'unreachable'; }
 settle(chat,request,{answers});
 return 'answered';
}

/** A person's choice on the Engine's Permission request the Turn waits on: one the request offered. One delivery at a
 * time: a second (another tab's) is `taken`. A choice sent whose answer is lost may have landed, and the Engine may
 * have run the tool: it stays the choice on its way, so the Engine's word that the request settled (`request.cancel`,
 * resolved, read live or with the missed events) settles it with that choice; only a call never sent drops it.
 * @param {{conversation:string,turn:string,request:string,choice:TurnChoice}} chosen
 * @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function chooseTurn({conversation,turn,request,choice}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='permission'||!open.ask.choices.includes(choice)) return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const before=open.delivering;
 open.claimed=true; open.delivering={choice};
 let answer;
 try { answer=await call(chat.link,'approval.respond',{session_id:chat.live,request_id:open.approval,choice}); }
 catch(error) { open.claimed=false; if(error instanceof NotSent) open.delivering=before; return 'unreachable'; }
 // Nothing resolved after an earlier choice whose answer was lost: that one settled it.
 if(!(Number(answer?.resolved)>0)) { settle(chat,request,before??{closed:true}); return 'gone'; }
 settle(chat,request,{choice});
 return 'answered';
}

// The commands and Skills of a Conversation's session (#1490, docs/engine-probes/conversation-socket.md section 5), in
// gtmworks's words: the built-in commands with their category, the aliases that name them, the Agent's Skills with the
// Engine's own count of their use, and a plugin's commands. A Conversation whose session this process does not hold yet
// is read on its Agent's profile, as Hermes Desktop reads a draft's. Read each time "/" opens, so a Skill added to the
// Agent is in it at once. Nothing is kept: the gate (lib/engine-commands.mjs) filters it before any page gets it.
/** @typedef {import('../engine-commands.mjs').Catalogue} Catalogue */
/** @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {{conversation:string|null}} read
 * @returns {Promise<{state:'read',catalogue:Catalogue}|{state:'unreachable'}>} */
export async function readCommands(connection,{conversation}) {
 if(!reachable(connection)) return {state:'unreachable'};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 // No Conversation (a draft, or one not the caller's): the profile's catalogue, never a held session's.
 const chat=conversation?chatOf(conversation):null;
 const held=chat?.attached&&chat.link===link?{session_id:chat.live}:{profile:connection.profile};
 try { return {state:'read',catalogue:catalogueOf(await call(link,'commands.catalog',held))}; }
 catch { return {state:'unreachable'}; }
}
/** @param {unknown} value */
const textOf=value=>typeof value==='string'?value:'';
/** @param {any} answer @returns {Catalogue} */
function catalogueOf(answer) {
 const pairs=new Map((Array.isArray(answer?.pairs)?answer.pairs:[]).filter(pair=>Array.isArray(pair)&&typeof pair[0]==='string').map(pair=>[pair[0],textOf(pair[1])]));
 const categories=Array.isArray(answer?.categories)?answer.categories:[];
 const commands=categories.filter(category=>!['Plugin commands','User commands'].includes(category?.name))
  .flatMap(category=>(Array.isArray(category?.pairs)?category.pairs:[]).filter(pair=>typeof pair?.[0]==='string').map(pair=>({name:pair[0],category:textOf(category.name),description:textOf(pair[1])})));
 const names=new Set(commands.map(command=>command.name));
 const canon=answer?.canon&&typeof answer.canon==='object'?answer.canon:{};
 const aliases=Object.fromEntries(Object.entries(canon).filter(([alias,name])=>typeof name==='string'&&names.has(name)&&alias!==name.toLowerCase()));
 const skillsOf=answer?.skills&&typeof answer.skills==='object'?answer.skills:{};
 const skills=Object.entries(skillsOf).map(([name,meta])=>({name,description:pairs.get(name)??'',usage:Number(/** @type {any} */(meta)?.usage)||0}));
 const pluginsOf=answer?.plugin_commands&&typeof answer.plugin_commands==='object'?answer.plugin_commands:{};
 const plugins=Object.entries(pluginsOf).map(([name,description])=>({name:`/${name}`,description:textOf(description)}));
 // The profile's own quick commands ("User commands"): neither listed nor run, and the Engine can run one in place of a
 // Skill's or a plugin's command of the same name, so their names are kept to refuse those too.
 const quick=categories.filter(category=>category?.name==='User commands').flatMap(category=>(Array.isArray(category?.pairs)?category.pairs:[]).filter(pair=>typeof pair?.[0]==='string').map(pair=>String(pair[0]).toLowerCase()));
 return {commands,aliases,skills,plugins,quick};
}

// The side tasks of a Conversation (#1502; docs/engine-probes/conversation-socket.md lines 17.x), run as Hermes Desktop
// runs them (use-prompt-actions/slash.ts `btw` and `background`): `/btw` with `prompt.btw`, a side question answered from
// a snapshot of the session that neither stops its Turn nor adds a row to it; `/bg` with `prompt.background`, a prompt
// run in a stored session of its own (`bg_…`), in the same profile, which a socket can resume as any session. Each answers
// its task's id at once; its answer comes later as `btw.complete` or `background.complete` on the asking session. The
// /btw answers this process heard are kept, by their task's id, only until asked for or until sideKept more came in.
const sideKept=200;
// How long a /btw is waited for: the side question is one call to the Agent's model.
const sideWait=180000;
/** @param {any} link @param {any} payload */
function sideDone(link,payload) {
 const task=typeof payload?.task_id==='string'?payload.task_id:'';
 if(!task) return;
 link.sides??=new Map();
 const text=textOf(payload.text);
 const waiting=link.sides.get(task);
 if(typeof waiting==='function') { link.sides.delete(task); waiting(text); return; }
 link.sides.set(task,text);
 for(const old of link.sides.keys()) { if(link.sides.size<=sideKept) break; if(typeof link.sides.get(old)!=='function') link.sides.delete(old); }
}
/** The answer of a side task, heard or still to come, or null once `wait` passed. @returns {Promise<string|null>} */
function sideAnswer(link,task,wait) {
 link.sides??=new Map();
 const heard=link.sides.get(task);
 if(typeof heard==='string') { link.sides.delete(task); return Promise.resolve(heard); }
 return new Promise(resolve=>{
  const timer=setTimeout(()=>{ if(link.sides.get(task)===done) link.sides.delete(task); resolve(null); },wait);
  timer.unref?.();
  const done=(/** @type {string} */ text)=>{ clearTimeout(timer); resolve(text); };
  link.sides.set(task,done);
 });
}
// An answer the Engine's side agent ended in error is worded `error: <reason>` (_spawn_side_agent).
const sideFailed=/^error: /;

// A /bg's session made a Conversation of its own (`follow`) has the task as its open Turn until the Engine says the task
// is done (`background.complete`): its page follows it as any Turn, the Agent working, and reads the session at its end;
// its row in the list shows it working. Only the Turn's start and its end are told: the side agent's steps and words come
// on no session this socket holds. The task is kept apart from the session's own Turns (`background`), so a person who
// opens the Conversation meanwhile, to send or to run a command, leaves it followed; nothing stops it (the Engine has no
// stop for a side task on its socket), so its view says so (`background`) and the page offers no Stop.
function backgroundTurn(link,{conversation,parent,task}) {
 link.backgrounds??=new Map();
 const chat=chatOf(conversation)??{...newChat(conversation,link,chatOf(parent)?.profile??''),stored:task};
 chat.background=task;
 const of=held.of.get(parent); if(of) held.of.set(conversation,of);
 link.backgrounds.set(task,conversation);
 keep(conversation,chat);
 add(chat,{turn:task,kind:'turn'});
 if(link.backgroundsEnded?.delete(task)) backgroundDone(link,task);
}
function backgroundDone(link,task) {
 const conversation=link.backgrounds?.get(task);
 // One that ends before its task is named here (the answer to prompt.background read after it) is kept for its naming.
 if(!conversation) {
  if(!task) return;
  link.backgroundsEnded??=new Set(); link.backgroundsEnded.add(task);
  for(const old of link.backgroundsEnded) { if(link.backgroundsEnded.size<=sideKept) break; link.backgroundsEnded.delete(old); }
  return;
 }
 link.backgrounds.delete(task);
 const chat=chatOf(conversation);
 if(chat?.background!==task) return;
 chat.background=null;
 add(chat,{turn:task,kind:'end',outcome:'done'});
}
/** The /bg task a Conversation's open Turn is, while it runs. @param {string} conversation @returns {string|null} */
export const backgroundOf=conversation=>chatOf(conversation)?.background??null;

/**
 * A side task run in the Conversation's session (#1502): `background`, a prompt in a background session of its own,
 * answered at once with that session's stored id; `btw`, a side question, answered with its answer when it comes within
 * `wait` (`asking` past it). The gate checked the command first (lib/engine-commands.mjs).
 * @param {{conversation:string,kind:'background'|'btw',text:string,wait?:number}} side
 * @returns {Promise<{state:'background',session:string}|{state:'answered',text:string}|{state:'asking'}|{state:'refused',message:string}|{state:'notOpen'|'unreachable'|'unknown'}>}
 */
export async function runSide({conversation,kind,text,follow=null,wait=sideWait}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 let task='';
 try { task=textOf((await call(chat.link,kind==='background'?'prompt.background':'prompt.btw',{session_id:chat.live,text}))?.task_id); }
 catch(error) {
  if(error instanceof Refused) return {state:'refused',message:error.message};
  if(error instanceof NotSent) return {state:'unreachable'};
  // Asked and not answered: the side task may run all the same, so it is never asked again on its own.
  return {state:'unknown'};
 }
 if(!sessionIdLike.test(task)) return {state:'unknown'};
 if(kind==='background') { if(follow) backgroundTurn(chat.link,{conversation:follow,parent:conversation,task}); return {state:'background',session:task}; }
 const answer=await sideAnswer(chat.link,task,wait);
 if(answer===null) return {state:'asking'};
 return sideFailed.test(answer)?{state:'refused',message:answer.replace(sideFailed,'')}:{state:'answered',text:answer};
}

/**
 * What runs beside the Conversation's session now (#1502, `/agents`), read as Hermes Desktop reads it
 * (slash-desktop-commands.ts `agents`): its sub-agents (`subagent.list`), each with its goal, its state and how many tools
 * it called, and its background processes still running (`process.list`), each by its command.
 * @param {{conversation:string}} read
 * @returns {Promise<{state:'agents',agents:{goal:string,status:string,tools:number,depth:number}[],processes:{command:string}[]}|{state:'notOpen'|'unreachable'}>}
 */
export async function readAgents({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try {
  const [agents,running]=await Promise.all([call(chat.link,'subagent.list',{session_id:chat.live}),call(chat.link,'process.list',{session_id:chat.live})]);
  const rows=(/** @type {unknown} */ list)=>Array.isArray(list)?list.filter(row=>row&&typeof row==='object'):[];
  return {state:'agents',
   agents:rows(agents?.subagents).map(row=>({goal:textOf(row.goal)||textOf(row.subagent_id),status:textOf(row.status)||'running',tools:Number(row.tool_count)>0?Number(row.tool_count):0,depth:Number(row.depth)>1?Math.floor(Number(row.depth)):1})),
   processes:rows(running?.processes).filter(row=>!row.status||row.status==='running').map(row=>({command:textOf(row.command)}))};
 } catch { return {state:'unreachable'}; }
}

/** What a command run in a Conversation answered (#1490): words to show (`output`), a message to send as its next Turn
 * (`send`: a Skill's, or a built-in that writes one, such as /plan), words to put back in the box (`prefill`: /undo),
 * another command it names (`alias`), or the Engine's refusal (`refused`, its own words).
 * @typedef {{state:'output',output:string}|{state:'send',message:string,display:string,notice:string}|{state:'prefill',text:string}|{state:'alias',target:string}|{state:'refused',message:string}|{state:'notOpen'|'unreachable'|'unknown'}} CommandAnswer */

/** @param {any} result @returns {CommandAnswer} */
function directiveOf(result) {
 if(result&&typeof result==='object'&&typeof result.type==='string') {
  if(result.type==='skill'||result.type==='send') return textOf(result.message).trim()?{state:'send',message:textOf(result.message),display:textOf(result.display),notice:textOf(result.notice)}:{state:'refused',message:''};
  if(result.type==='prefill') return {state:'prefill',text:textOf(result.message)};
  if(result.type==='alias') return {state:'alias',target:textOf(result.target)};
  return {state:'output',output:workerWords(result.output)};
 }
 return {state:'output',output:workerWords(result?.output)};
}
// A command the Engine runs in its slash worker (a CLI of its own) may begin with the worker's progress line, "⏳ Processing
// skills command..." (probe lines 17.25 to 17.34): it says nothing once the answer is in, so it is not shown.
/** @param {unknown} output */
const workerWords=output=>textOf(output).replace(/^⏳ Processing [\w-]+ command\.\.\.\n?/,'');

/**
 * A built-in command run in the Conversation's session, with the Engine's own command method (`slash.exec`); a Skill or
 * a plugin's command (`dispatch`) with the one Hermes Desktop sends them with (`command.dispatch`). The gate checked it
 * first (lib/engine-commands.mjs): nothing here decides who may run what.
 * `skill`: a Skill's dispatch, which only builds its message, so a lost answer may be asked again.
 * @param {{conversation:string,name:string,arg:string,dispatch?:boolean,skill?:boolean}} run @returns {Promise<CommandAnswer>}
 */
export async function runCommand({conversation,name,arg,dispatch=false,skill=false}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try {
  const result=dispatch?await call(chat.link,'command.dispatch',{session_id:chat.live,name:name.replace(/^\//,''),arg})
   :await call(chat.link,'slash.exec',{session_id:chat.live,command:`${name.replace(/^\//,'')}${arg?` ${arg}`:''}`});
  return directiveOf(result);
 } catch(error) {
  if(error instanceof Refused) return {state:'refused',message:error.message};
  // Never sent (the socket was already closing): nothing ran, so it may be asked again.
  if(error instanceof NotSent) return {state:'unreachable'};
  // Asked and not answered: a built-in or a plugin's command may have run (a /cron made, a /title set, a plugin's
  // handler), so it is `unknown`, never run again on its own. A Skill's command.dispatch only builds its message.
  return {state:skill?'unreachable':'unknown'};
 }
}

/**
 * A file a person referenced with "@" (#1501), staged on the Engine for the Conversation's next Turn with Hermes's own
 * attach methods (tui_gateway/methods_prompt.py, read in the pinned Engine's code): a file with `file.attach`, its bytes
 * given as a data URL and never a path, so the Engine reads nothing of its own disk for it, and answering the `@file:`
 * reference the Engine expands (`ref`); an image with `image.attach_bytes`, which the next submit hands the model, and
 * which answers no reference. lib/conversation-references.mjs reads the bytes inside the Work sandbox first.
 * @param {{conversation:string,name:string,type:string,body:Uint8Array,image:boolean,wait?:number}} staged
 * @returns {Promise<{state:'attached',ref:string|null}|{state:'notOpen'|'refused'|'unreachable'}>}
 */
export async function attachReference({conversation,name,type,body,image,wait=callTime}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 const base64=Buffer.from(body).toString('base64');
 try {
  if(image) {
   // An answer late on an open socket names an image the Engine staged all the same: it is waited for (the send it was
   // staged for holds its Conversation meanwhile, lib/conversation-references.mjs) and let go, so no other send takes it.
   const answer=await stageImage(chat.link,chat.live,'image.attach_bytes',{content_base64:base64,filename:name},wait);
   // The image's path on the Engine names it for `image.detach`, should the send it was staged for not go.
   if(answer?.attached!==true||typeof answer.path!=='string'||!answer.path) return {state:'refused'};
   chat.staged.push(answer.path);
   return {state:'attached',ref:answer.path};
  }
  // The pinned Engine cannot take back a file it wrote (no file.detach): one staged for a send that then did not go is
  // named again when the same file is staged again on that session, not written a second time (#1494, #1696 review).
  const key=createHash('sha256').update(`${name}\0${type}\0${base64}`).digest('hex');
  const kept=chat.unsentFiles.get(key);
  if(kept?.live===chat.live) return {state:'attached',ref:kept.ref};
  const answer=await call(chat.link,'file.attach',{session_id:chat.live,data_url:`data:${/^[\w.+-]+\/[\w.+-]+$/.test(type)?type:'application/octet-stream'};base64,${base64}`,name});
  const ref=typeof answer?.ref_text==='string'&&answer.ref_text.startsWith('@file:')&&!/\s/.test(answer.ref_text.replace(/^@file:(`[^`]*`|"[^"]*"|'[^']*')$/,''))?answer.ref_text:null;
  if(ref) chat.unsentFiles.set(key,{live:chat.live,ref});
  return ref?{state:'attached',ref}:{state:'refused'};
 } catch(error) { return {state:error instanceof Refused?'refused':'unreachable'}; }
}

/** An image staged for a send that did not go, let go (`image.detach {session_id, path}`, tui_gateway/methods_prompt.py):
 * the Engine hands every staged image to the session's next Turn. @param {{conversation:string,path:string}} image
 * @returns {Promise<{state:'detached'|'notOpen'|'unreachable'}>} */
export async function detachImage({conversation,path}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 chat.staged=chat.staged.filter(each=>each!==path);
 try { await call(chat.link,'image.detach',{session_id:chat.live,path}); return {state:'detached'}; }
 catch { return {state:'unreachable'}; }
}

/** The Agent's toolsets as its Conversation's session has them (#1501, `toolsets.list`), for the tools "@" offers; a
 * Conversation whose session this process does not hold has none. @param {{conversation:string}} read
 * @returns {Promise<{state:'read',rows:unknown}|{state:'notOpen'|'unreachable'}>} */
export async function readToolsets({conversation}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try { return {state:'read',rows:(await call(chat.link,'toolsets.list',{session_id:chat.live}))?.toolsets}; }
 catch { return {state:'unreachable'}; }
}

/**
 * The person's reaction on one of the Conversation's messages, named by the Engine's row of it, with the Engine's own
 * reaction (Tapback: one per author, which replaces the one before; null takes it off), on the session `openTurns`
 * opened (#1492, docs/engine-probes/message-reactions.md). The Engine keeps it on that row; nothing is kept here. It
 * starts no Turn. `missing` is a row that is not the session's. The reactions on the row after it are answered as the
 * Engine gave them.
 * @param {{conversation:string,row:number,emoji:string|null}} react
 * @returns {Promise<{state:'reacted',reactions:{emoji:string,author:string}[]}|{state:'notOpen'|'missing'|'unreachable'}>}
 */
export async function reactTurn({conversation,row,emoji}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 try {
  const answer=await call(chat.link,'message.react',{session_id:chat.live,row_id:row,emoji,author:'user'});
  const reactions=Array.isArray(answer?.reactions)?answer.reactions.filter((/** @type {any} */ each)=>typeof each?.emoji==='string'&&typeof each?.author==='string').map((/** @type {any} */ {emoji,author})=>({emoji,author})):[];
  return {state:'reacted',reactions};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===4040?'missing':'unreachable'};
 }
}

/**
 * A new session that goes on from one point of the Conversation's session (#1491, Hermes Desktop's "branch"): the
 * Engine copies the first `count` rows a person reads of the session `openTurns` opened (a person's message or an
 * Agent's with words, counted from its start) into a new stored session of the same profile, whose stored id is
 * answered, and leaves this one as it was (docs/engine-probes/conversation-socket.md, section 11). `branch` is the id
 * the person's page chose for it: the same Conversation, person and branch asked again answer the same session, so a press
 * whose answer was lost never makes two. The Engine's key is made of all three, so the same id asked of another
 * Conversation, or by another person, is a branch of its own, whatever the Engine keys its branches by. `name` is its
 * title. `empty` is a session with nothing to copy.
 * @param {{conversation:string,person:string,branch:string,count:number,name?:string}} branch
 * @returns {Promise<{state:'branched',session:string,count:number}|{state:'notOpen'|'empty'|'unreachable'}>}
 */
export async function branchTurns({conversation,person,branch,count,name}) {
 const chat=chatOf(conversation);
 if(!chat?.attached||!chat.link.socket) return {state:'notOpen'};
 if(!Number.isSafeInteger(count)||count<1) return {state:'empty'};
 const key=`gtmworks-branch:${createHash('sha256').update(`${conversation}:${person}:${branch}`).digest('hex')}`;
 try {
  const answer=await call(chat.link,'session.branch',{session_id:chat.live,count,...(name?{name}:{}),idempotency_key:key});
  const stored=String(answer?.stored_session_id??'');
  if(!sessionIdLike.test(stored)) return {state:'unreachable'};
  return {state:'branched',session:stored,count:Number(answer?.message_count)||count};
 } catch(error) { return {state:error instanceof Refused&&error.code===4008?'empty':'unreachable'}; }
}

/** The Turn the Conversation has open now, as this process follows it, or the one a send just started, which the Engine
 * has not begun yet; null when it has none. @param {string} conversation */
export const openTurn=conversation=>{ const chat=chatOf(conversation); return chat?.turn??chat?.waiting[0]??chat?.retry?.turn??chat?.background??null; };

/** The open Turn a stop reaches: the Conversation's own, a retry waiting for its rate limit's reset too, not a `/bg` task
 * it follows, which the Engine has no stop for on its socket (#1502). Archiving asks about and stops this one only.
 * @param {string} conversation */
export const stoppableTurn=conversation=>{ const chat=chatOf(conversation); return chat?.turn??chat?.waiting[0]??chat?.retry?.turn??null; };

/** The retry of the Conversation's last Turn, scheduled at its rate limit's reset and not sent yet: its name and when it
 * is sent (epoch milliseconds); null when none waits. @param {string} conversation @returns {{turn:string,at:number}|null} */
export const scheduledRetry=conversation=>{ const retry=chatOf(conversation)?.retry; return retry?{turn:retry.turn,at:retry.at}:null; };

/** The Conversation's session as this process holds it on the Engine's socket: `session`, the Engine's own stored id,
 * once open, which a first send's row takes only after; `opening` while the Engine makes or resumes it, when the row may
 * still name the id gtmworks chose, which the Engine does not hold; null when this process holds none.
 * @param {string} conversation @returns {{session:string}|{opening:true}|null} */
export const heldSession=conversation=>{
 const stored=chatOf(conversation)?.stored;
 if(stored) return {session:stored};
 return held.opening.has(conversation)?{opening:true}:null;
};

/** Whether a Turn of the Conversation ended in this process, among the events it keeps. @param {string} conversation */
export const turnEnded=conversation=>(chatOf(conversation)?.events??[]).some(event=>event.kind==='end');

/** The Engine's rows of the messages of the Conversation's Turns this process knows, in the order they began: those that
 * ended among the events it keeps, then the one open now, once its row is known. What each Turn did is read from the
 * answers after its own message (lib/company-apps.mjs noteToolSignIns), so a Turn that began after another hides none of
 * its answers. @param {string} conversation @returns {number[]} */
export const turnRows=conversation=>{
 const chat=chatOf(conversation); if(!chat) return [];
 const rows=chat.events.flatMap(event=>event.kind==='end'&&event.row!==undefined?[event.row]:[]);
 const open=chat.turn?chat.rows.get(chat.turn):undefined;
 return [...new Set(open!==undefined?[...rows,open]:rows)];
};

/** How long the Turn that answered the Engine's row `row` of a person's message thought, in milliseconds (#1487), while
 * this process keeps that Turn's end; null when it did not think, or is not kept. The time is measured as the Turn ran
 * and kept nowhere else: a read of the session after it is let go shows the thinking without its time.
 * @param {string} conversation @param {number} row @returns {number|null} */
export const thoughtTime=(conversation,row)=>{
 const end=chatOf(conversation)?.events.findLast(event=>event.kind==='end'&&event.row===row);
 return typeof end?.thought==='number'?end.thought:null;
};

/**
 * How a Turn ended and the model that served it, once it has: `served` is the provider and model the Engine reports as a
 * finished Turn settles, null when it reported none (a Turn that did not finish, or no report within `wait` ms after its
 * end). Null when this process lets the Conversation go first, or `signal` ends the wait.
 * @param {string} conversation @param {string} turn @param {{signal?:AbortSignal,wait?:number}} [options]
 * @returns {Promise<{outcome:'done'|'stopped'|'failed',served:{provider:string,model:string}|null}|null>}
 */
export async function turnSettled(conversation,turn,{signal,wait=10000}={}) {
 if(signal?.aborted) return null;
 const stop=new AbortController();
 const abort=()=>stop.abort(); signal?.addEventListener('abort',abort,{once:true});
 let outcome=/** @type {'done'|'stopped'|'failed'|null} */(null); let timer;
 try {
  for await(const event of followTurns(conversation,0,stop.signal)) {
   if(event.turn!==turn) continue;
   if(event.kind==='served') return {outcome:outcome??'done',served:event.served};
   if(event.kind==='end') {
    outcome=event.outcome;
    if(outcome!=='done') return {outcome,served:null};
    timer=setTimeout(abort,wait); timer.unref?.();
   }
  }
  return outcome?{outcome,served:null}:null;
 } finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
}

/** The Conversation's events after the `since`-th, as this process kept them. @param {string} conversation @param {number} since @returns {TurnEvent[]} */
export const turnEvents=(conversation,since)=>(chatOf(conversation)?.events??[]).filter(event=>event.n>since);

/**
 * The Conversation's events after the `since`-th as they come, until `signal` ends the read.
 * @param {string} conversation @param {number} since @param {AbortSignal} signal @returns {AsyncGenerator<TurnEvent>}
 */
export async function* followTurns(conversation,since,signal) {
 let seen=since;
 // Where this reader has read to, which the events kept never join across (compact).
 const reader={seen}; let reading=null;
 try {
  for(;;) {
   const chat=chatOf(conversation);
   if(chat&&reading!==chat) { reading?.readers.delete(reader); chat.readers.add(reader); reading=chat; }
   // The events read now are told from this copy, whatever the events kept become meanwhile: this reader's place is the
   // last of them from here on.
   const fresh=turnEvents(conversation,seen);
   reader.seen=fresh.at(-1)?.n??seen;
   for(const event of fresh) { seen=event.n; yield event; }
   if(signal.aborted) return;
   await new Promise(resolve=>{
    const listeners=chat?.listeners??null;
    const done=()=>{ listeners?.delete(done); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(undefined); };
    // A Conversation this process holds nothing of yet is looked at again in a moment.
    const timer=setTimeout(done,listeners?60000:1000);
    listeners?.add(done); signal.addEventListener('abort',done,{once:true});
    // An event added while the reader was away (between its last yield and now) told no listener: it is read at once.
    if(turnEvents(conversation,seen).length) done();
   });
   if(signal.aborted) return;
  }
 } finally { reading?.readers.delete(reader); }
}

/** The Conversation's sub-agents as this process keeps their views, the oldest first: none when it keeps none.
 * @param {string} conversation @returns {SubagentView[]} */
export const subagents=conversation=>[...(chatOf(conversation)?.subs.values()??[])].map(sub=>({...sub,lines:[...sub.lines]}));

/**
 * The Conversation's sub-agents, all of their views each time one changes, until none works or `signal` ends the read:
 * the first at once, the last once every one ended.
 * @param {string} conversation @param {AbortSignal} signal @returns {AsyncGenerator<SubagentView[]>}
 */
export async function* followSubagents(conversation,signal) {
 let seen=-1; let watched=false;
 for(;;) {
  const chat=chatOf(conversation);
  const now=chat?.subsSeen??0;
  if(now!==seen) {
   seen=now; const views=subagents(conversation); yield views;
   if(views.some(sub=>sub.state==='working')) watched=true;
   else { if(watched) await turnBegun(conversation,signal); return; }
  }
  if(signal.aborted) return;
  // A minute with no change ends the read, so the page reads its session again: a sub-agent whose end this process
  // missed (a drop whose replay no longer held it) is ended there.
  const quiet=await new Promise(resolve=>{
   const listeners=chat?.listeners??null;
   const done=(timedOut=false)=>{ listeners?.delete(woken); signal.removeEventListener('abort',woken); clearTimeout(timer); resolve(timedOut); };
   const woken=()=>done(false);
   const timer=setTimeout(()=>done(true),quietMost);
   listeners?.add(woken); signal.addEventListener('abort',woken,{once:true});
   if((chatOf(conversation)?.subsSeen??0)!==seen) woken();
  });
  if(signal.aborted||quiet&&(chatOf(conversation)?.subsSeen??0)===seen) return;
 }
}
const quietMost=60000;

// Once the sub-agents a read watched work ended, the Engine answers their result in a Turn of its own (line 16.4): the
// read ends once that Turn began, so the page that reads on finds it open, or after turnWait when none begins.
const turnWait=30000;
// It is told by the Turns begun since the last sub-agent ended, so a Turn of the person's open then is not it, and one
// that began and ended while the read was away still is.
async function turnBegun(conversation,signal) {
 const chat=chatOf(conversation);
 const begun=()=>(chat.turnsBegun??0)>(chat.subsEndedAt??0);
 if(!chat||begun()||signal.aborted) return;
 await new Promise(resolve=>{
  const done=()=>{ if(!begun()&&!signal.aborted&&Date.now()<until) return; chat.listeners.delete(done); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(undefined); };
  const until=Date.now()+turnWait;
  const timer=setTimeout(()=>{ chat.listeners.delete(done); signal.removeEventListener('abort',done); resolve(undefined); },turnWait);
  chat.listeners.add(done); signal.addEventListener('abort',done,{once:true});
 });
}

// The logs of another app the Engine's importer reads (hermes_cli/foreign_sessions.py _SOURCES): under the home of the
// process that serves the socket, which is the root its files route writes under (/opt/data in the pinned image), each
// in a folder of its own one level down (Claude Code's `projects/*/*.jsonl`, Codex's `sessions/**/rollout-*.jsonl`).
const foreignPlaces={claude:{folder:'.claude/projects',file:name=>`${name}.jsonl`},codex:{folder:'.codex/sessions',file:name=>`rollout-${name}.jsonl`}};
// How long the Engine may take to write and to read a log of its largest (32 MB, foreign_sessions_browser.py).
const importTime=60000;

/**
 * A session another app wrote, a Claude Code or a Codex log a person uploaded, imported into the Agent's profile by the
 * Engine's own importer (#1498, docs/engine-probes/conversation-socket.md section 14), as Hermes Desktop imports one: the
 * importer reads only logs on the Engine's own disk, by the handle it lists them by, so the log is written there first
 * through the Engine's files route, in a folder of its own, imported by its handle (session.foreign.import), and its
 * folder removed again whatever the answer. gtmworks reads nothing of the log. `again` is an import the profile already
 * held, the Engine's first one: one foreign session is imported once per profile.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{source:'claude'|'codex',data:Uint8Array}} log
 * @returns {Promise<{state:'imported',session:string,again:boolean}|{state:'notSession'|'tooLarge'|'unreachable'|'unknown'}>}
 */
export async function importSession(connection,{source,data}) {
 const place=foreignPlaces[source];
 if(!place||!reachable(connection)) return {state:'unreachable'};
 const link=linkOf(connection);
 if(!await ready(link)) return {state:'unreachable'};
 const name=randomUUID();
 const folder=`${place.folder}/gtmworks-${name}`;
 let placed=null, asked=false;
 try {
  const written=await manage(connection,'/api/files/upload',{method:'POST',timeout:importTime,
   body:{path:`${folder}/${place.file(name)}`,data_url:`data:application/octet-stream;base64,${Buffer.from(data).toString('base64')}`,overwrite:false}});
  placed=typeof written.result?.path==='string'&&written.result.path.startsWith('/')?written.result.path:null;
  if(!written.response.ok||!placed) return {state:'unreachable'};
  // The handle the Engine lists a log by (foreign_sessions_browser.py _candidates): never a path, which a request may not name.
  const handle=createHash('sha256').update(`${source}:${placed}`).digest('hex');
  // Once the import is asked, an answer lost or unreadable may still have imported it: that outcome is unknown, and the
  // same log imported again is answered with the first import (line 14.10), so a retry is safe.
  asked=true;
  const imported=await call(link,'session.foreign.import',{id:handle,profile:connection.profile},importTime);
  const session=String(imported?.session_id??'');
  if(!sessionIdLike.test(session)) return {state:'unknown'};
  return {state:'imported',session,again:imported?.already_imported===true};
 } catch(error) {
  // The importer's refusals of the log itself (-32602), in the Engine's words (section 14, lines 14.14 and 14.15).
  if(error instanceof Refused&&error.code===-32602&&/no readable conversation/i.test(error.message)) return {state:'notSession'};
  if(error instanceof Refused&&error.code===-32602&&/exceeds/i.test(error.message)) return {state:'tooLarge'};
  // A socket closed before the import was sent (NotSent) asked nothing of the Engine: that is unreachable, not unknown.
  return {state:asked&&!(error instanceof Refused)&&!(error instanceof NotSent)?'unknown':'unreachable'};
 } finally {
  // The Engine lists any log left there to whoever asks; once imported, its session holds what it needs. Its folder is
  // removed by the name gtmworks chose, whatever the upload answered: one written while its answer was lost goes too.
  // A removal that fails is logged, never the log's name or bytes: the folder is gtmworks's own, and the import's answer
  // stands, since the session is the profile's already.
  const removed=await manage(connection,'/api/files',{method:'DELETE',body:{path:folder,recursive:true}}).then(answer=>answer.response.ok||answer.response.status===404,()=>false);
  if(!removed) logActionFailure('conversation',new Error('Imported session file not removed from the Engine'));
 }
}

/**
 * The stored sessions the Engine has a Turn running on now, or waiting on its person's answer (session.active_list: its
 * live sessions, whatever socket made them), by their stored ids; null when the Engine cannot be asked. Asked at most
 * once a second for an Engine: every reader that opens a page at once is answered by the same ask.
 * @param {{address:string,key:string,managementAddress?:string}} connection @returns {Promise<Set<string>|null>}
 */
export async function runningSessions(connection) {
 if(!reachable(connection)) return null;
 const link=linkOf(connection);
 if(link.active&&Date.now()-link.active.at<1000) return link.active.answer;
 const answer=(async()=>{
  if(!await ready(link)) return null;
  try {
   const listed=await call(link,'session.active_list',{});
   const sessions=Array.isArray(listed?.sessions)?listed.sessions:[];
   return new Set(sessions.flatMap(session=>session?.status!=='idle'&&typeof session?.session_key==='string'&&sessionIdLike.test(session.session_key)?[session.session_key]:[]));
  } catch { return null; }
 })();
 link.active={at:Date.now(),answer};
 return answer;
}

/**
 * A Conversation this process holds nothing of, whose session the Engine runs a Turn on now (this process started after
 * it began, or its socket was let go since): its session resumed and its Turn followed from its start, as `openTurns` does. Answers whether it is
 * followed now. One this process holds already is left as it is; one it is opening now (another reader's recovery, a
 * send) is answered once that open settles, so no reader is told no Turn runs while it is being resumed. Only the stored
 * session is resumed: one the Engine refuses is not recovered, and no session is made in its place.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * `of` names its Company and Agent, as `openTurns` takes them, so its Agent's face shows the Turn recovered.
 * @param {{conversation:string,session:string,of?:{company:string,agent:string}}} held @returns {Promise<boolean>}
 */
export async function recoverTurns(connection,{conversation,session,of}) {
 for(let opening=held.opening.get(conversation);opening;opening=held.opening.get(conversation)) await opening;
 if(chatOf(conversation)?.attached) return openTurn(conversation)!==null;
 const running=await runningSessions(connection);
 if(!running?.has(session)) return false;
 const opened=await openTurns(connection,{conversation,session,resumeOnly:true,of});
 return opened.state==='open'&&openTurn(conversation)!==null;
}


// --- An Agent's projects (#1497) ----------------------------------------------------------------------------------------
// A project is the Engine's own (tui_gateway/methods_projects.py, hermes_cli/projects_db.py): one store for each profile,
// with one active pointer, driven over the same socket as Hermes Desktop's projects sidebar drives it (section 7 of
// docs/engine-probes/conversation-socket.md). gtmworks stores none of it. The Engine checks no folder, so the path is
// built here, inside the Agent's own folder of the Company's Work sandbox, from a relative path checked first; and a
// project the Engine holds anywhere else (made by another of Hermes's apps) is neither shown nor opened.

// The faces' eight colours (lib/agent-look.ts): no project is ever orange, which means "waiting on you".
const projectColours=/** @type {readonly string[]} */(lookChoices.colour);
// A folder of the work folder by a relative path of plain names, as the Library names one (lib/engine/files.mjs).
const plainName=/^(?!\.)[^/\\:\0]{1,128}$/;
/** @param {unknown} raw @returns {string|null} */
function relativeFolder(raw) {
 if(typeof raw!=='string'||!raw||raw.length>512) return null;
 const parts=raw.split('/');
 if(parts.length>8||parts.some(part=>!plainName.test(part)||part==='..')) return null;
 return parts.join('/');
}
// The Agent's own folder of the work folder, as the work sandbox names it.
const agentFolder=profile=>`${workFolder}/${profile}`;
/** A project the Engine holds, when its folder is inside the Agent's own work folder: its folder relative to that.
 * @param {string} profile @param {any} project @returns {{path:string,folder:string}|null} */
function ownFolder(profile,project) {
 const path=typeof project?.primary_path==='string'?project.primary_path.replace(/\/+$/,''):'';
 const root=`${agentFolder(profile)}/`;
 if(!path.startsWith(root)) return null;
 const folder=relativeFolder(path.slice(root.length));
 return folder?{path,folder}:null;
}

/** @typedef {{id:string,name:string,folder:string,color:string|null,hidden:boolean,sessions:string[]}} Project */

// One call on the Engine's socket that belongs to no Conversation: refused answers are the Engine's codes, a socket that
// does not open is unreachable.
async function engineCall(connection,method,params,wait=callTime) {
 if(!reachable(connection)) throw new NotSent('unreachable');
 const link=linkOf(connection);
 if(!await ready(link)) throw new NotSent('unreachable');
 return await call(link,method,params,wait);
}

/**
 * The Agent's projects as the Engine keeps them, each with the stored ids of the sessions in its folder (the Engine's own
 * grouping, `projects.tree`), and the one set active. A hidden project groups none.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @returns {Promise<{state:'found',projects:Project[],active:string|null}|{state:'unreachable'}>}
 */
export async function readProjects(connection) {
 try {
  const [list,tree]=await Promise.all([
   engineCall(connection,'projects.list',{profile:connection.profile}),
   // `sessionIds` holds every session of a project, whatever the previews (tui_gateway/project_tree.py).
   engineCall(connection,'projects.tree',{profile:connection.profile,preview_limit:0}),
  ]);
  const grouped=new Map((Array.isArray(tree?.projects)?tree.projects:[]).map(node=>[String(node?.id??''),Array.isArray(node?.sessionIds)?node.sessionIds.filter(id=>typeof id==='string'&&sessionIdLike.test(id)):[]]));
  /** @type {Project[]} */
  const projects=[];
  for(const project of Array.isArray(list?.projects)?list.projects:[]) {
   const own=ownFolder(connection.profile,project);
   if(!own||typeof project.id!=='string'||!project.id) continue;
   projects.push({id:project.id,name:String(project.name??'').trim()||own.folder.split('/').at(-1),folder:own.folder,
    color:projectColours.includes(project.color)?project.color:null,hidden:project.archived===true||project.archived===1,sessions:grouped.get(project.id)??[]});
  }
  const active=typeof list?.active_id==='string'&&projects.some(project=>project.id===list.active_id)?list.active_id:null;
  return {state:'found',projects,active};
 } catch { return {state:'unreachable'}; }
}

/**
 * A folder of the Agent's own work folder made one of its projects, named after the folder unless named, with the first
 * of the eight colours no other project of the Agent has. `refused` is a folder that is not a plain one inside it,
 * `taken` one that is already a project.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{folder:string,name?:string,color?:string}} made
 * @returns {Promise<{state:'made',project:string}|{state:'refused'|'taken'|'unreachable'}>}
 */
export async function makeProject(connection,{folder,name,color:asked}) {
 const relative=relativeFolder(folder);
 if(!relative||asked!==undefined&&!projectColours.includes(asked)) return {state:'refused'};
 try {
  const list=await engineCall(connection,'projects.list',{profile:connection.profile});
  const used=new Set((Array.isArray(list?.projects)?list.projects:[]).map(project=>project?.color));
  const color=asked??projectColours.find(each=>!used.has(each))??projectColours[0];
  const path=`${agentFolder(connection.profile)}/${relative}`;
  const answer=await engineCall(connection,'projects.create',{profile:connection.profile,name:(name??'').trim()||relative.split('/').at(-1),folders:[path],primary_path:path,color});
  const id=answer?.project?.id;
  return typeof id==='string'&&id?{state:'made',project:id}:{state:'unreachable'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5063?'taken':'unreachable'};
 }
}

/**
 * One of the Agent's projects renamed, recoloured, set active or not, hidden or shown, each with the Engine's own method.
 * An empty name keeps the old one; a colour not among the eight is refused.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{id:string,name?:string,color?:string,active?:boolean,hidden?:boolean}} change
 * @returns {Promise<{state:'changed'|'missing'|'refused'|'unreachable'}>}
 */
export async function changeProject(connection,{id,name,color,active,hidden}) {
 if(typeof id!=='string'||!id) return {state:'missing'};
 if(color!==undefined&&!projectColours.includes(color)) return {state:'refused'};
 const profile=connection.profile;
 try {
  const found=await engineCall(connection,'projects.get',{profile,id});
  if(!ownFolder(profile,found?.project)) return {state:'missing'};
  const patch={...(typeof name==='string'&&name.trim()?{name:name.trim().slice(0,120)}:{}),...(color!==undefined?{color}:{})};
  if(Object.keys(patch).length) await engineCall(connection,'projects.update',{profile,id,...patch});
  if(hidden!==undefined) await engineCall(connection,'projects.archive',{profile,id,...(hidden?{}:{restore:true})});
  if(active!==undefined) await engineCall(connection,'projects.set_active',{profile,...(active?{id}:{})});
  return {state:'changed'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5062?'missing':'unreachable'};
 }
}

/**
 * One of the Agent's projects deleted from the Engine's store: its folder, its files and its Conversations stay.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection @param {{id:string}} gone
 * @returns {Promise<{state:'deleted'|'missing'|'unreachable'}>}
 */
export async function deleteProject(connection,{id}) {
 if(typeof id!=='string'||!id) return {state:'missing'};
 try {
  const found=await engineCall(connection,'projects.get',{profile:connection.profile,id});
  if(!ownFolder(connection.profile,found?.project)) return {state:'missing'};
  await engineCall(connection,'projects.delete',{profile:connection.profile,id});
  return {state:'deleted'};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===5062?'missing':'unreachable'};
 }
}

// A side model's whole answer, not one call's quick reply: the Engine answers `llm.oneshot` only once the model is done.
const ideaTime=120000;
/**
 * An idea for a project (IDEA.md's body), asked once of the Agent's own side model as Hermes Desktop's "Generate idea"
 * asks it (`llm.oneshot`, apps/desktop/src/store/projects.ts generateProjectIdea), told the project's name and the names
 * of what its folder holds. Nothing is written: the person's page writes it to the folder.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * @param {{name:string,files:string[]}} asked
 * @returns {Promise<{state:'written',text:string}|{state:'empty'|'unreachable'}>}
 */
export async function generateIdea(connection,{name,files}) {
 const listed=files.slice(0,60).map(file=>`- ${String(file).slice(0,128)}`).join('\n');
 try {
  const answer=await engineCall(connection,'llm.oneshot',{profile:connection.profile,temperature:1,
   instructions:'You write a project\'s idea as a short IDEA.md body: a one-line summary of what the project is for, then 3 to 5 bullet goals. Use the language of the project\'s name. No preamble, no code fences, under 120 words.',
   input:`Project name: ${String(name).slice(0,120)}${listed?`\nWhat its folder holds:\n${listed}`:''}`},ideaTime);
  const text=typeof answer?.text==='string'?answer.text.trim():'';
  return text?{state:'written',text:text.slice(0,20000)}:{state:'empty'};
 } catch { return {state:'unreachable'}; }
}

/** Closes every socket and forgets every Conversation (tests). */
export function forgetTurns() {
 for(const chat of held.chats.values()) clearTimeout(chat.retry?.timer);
 for(const link of held.links.values()) { clearTimeout(link.timer); const socket=link.socket; link.socket=null; link.ready=null; try { socket?.close(); } catch { /* closed */ } }
 held.links.clear(); held.chats.clear(); held.opening.clear(); held.of.clear();
}
