import { randomUUID } from 'node:crypto';
import { asHolder, holds } from '../../holding.mjs';
import { errorLine, stepDetail } from '../../step-detail.mjs';
import { holdEnd, holdFeed, newHold } from '../../silent-reply.mjs';
import { answersInside, cardLeft, bridgeCall, bridgeTools, callsInside, cleanPreview, connectorCall, failedResult, failedWhole, labelText, previewOf, saysPath, sessionIdLike, stepTool } from '../sessions.mjs';
import { chatOf } from './chats.mjs';
import { skipRepeats } from './dropped.mjs';
import { cardMoved, cardOpened } from './connections.mjs';
import { noLongerWaits, settle } from './requests.mjs';
import { joinedEnd } from './joined.mjs';
import { cancelRetry, failed } from './retry.mjs';
import { markStop } from '../plugin.mjs';
import { letGo, rowOf } from './send.mjs';
import { runningSessions } from './resume.mjs';
import { servedBy } from './served.mjs';
import { steerLands, steersAtEnd } from './steer.mjs';
import { shelfHeard } from './shelf.mjs';
import { subagentHeard } from './subagents.mjs';
import { told } from './told.mjs';
/** @typedef {import('./requests.mjs').TurnAsk} TurnAsk */
/** @typedef {import('./requests.mjs').TurnSettled} TurnSettled */
/** @typedef {import('./retry.mjs').TurnLimit} TurnLimit */

// The Engine's status line while a provider makes it wait (#2520): `thinking.delta` frames are mostly spinner rewrites, and
// the explained waits the core sends after a long silence ("⏳ rate limited — resets in ~3d 6h, retrying in 600s (attempt
// 1/3)", agent/turn_recovery.py) are the ones that name the wait, as Hermes Desktop's status row takes them
// (apps/desktop store/provider-wait.ts providerWaitText). The managed-local model's load progress is left out: it is a
// percent drawn many times a second, which the page has no bar for. shortcut: the Engine's own English words are shown
// as sent, as Desktop shows them; upgrade when the Engine sends the wait as data.
const waitLine=/^(?:⏳|⚠|↻|⚙)\s*(?:(?:still\s+)?waiting on|no (?:output|response)|model returned|rate limited|provider (?:overloaded|temporarily unavailable))/i;
/** @param {unknown} text @returns {string} the wait line without its marker, or '' for any other frame */
const waitOf=text=>{ const line=typeof text==='string'?text.trim():''; return waitLine.test(line)?line.replace(/^(?:⏳|⚠|↻|⚙)\uFE0F?\s*/u,''):''; };
// The Turn's wait line, told to its readers each time it changes: '' says it ended.
/** @param {any} chat @param {string} text */
function waitIs(chat,text) {
 if(!chat.turn||(chat.wait??'')===text) return;
 chat.wait=text;
 add(chat,{turn:chat.turn,kind:'wait',text});
}
// Whether the Engine sums up the session's earlier messages now (#5481), told to the Turn's readers as it begins and as it ends.
/** @param {any} chat @param {boolean} on */
function compactingIs(chat,on) {
 if(!!chat.compacting===on) return;
 chat.compacting=on;
 if(chat.turn) add(chat,{turn:chat.turn,kind:'summing',on});
}
const progresses=new Set(['reasoning.delta','reasoning.available','tool.start','tool.complete','message.delta']);

// The live steps of a Turn (#1753): the Engine's events of a Conversation's session read into gtmworks's own (a Turn
// began, its thinking, its Steps, the reply's words, its end), kept for the readers who come back.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// When a Turn began and when each of its Steps started (#1549), `at` on this process's clock, so a page counts how long
// each has run however late it opens: none on a Turn or a Step heard while played back after a drop, whose time the
// Engine does not say.
// A Turn's thinking (#1487): `ms` is how long the Turn has thought so far, and the end's `thoughts` how long each piece of it
// took, a piece for each place among its calls (#5523), for a Turn that thought; neither when part of it was played back after a drop, whose time this process cannot know.
/** @typedef {{n:number,turn:string,key?:string}&({kind:'turn',at?:number,self?:true}|{kind:'sent',at?:number,text:string,via?:string,files?:string[],carries?:import('../../carried-boards.mjs').BoardCarried[]}|{kind:'uid'}|{kind:'joined'}|{kind:'thought',text:string,ms?:number}|{kind:'step',step:{call:string,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,at?:number,error?:string,whiteboard?:string,detail?:import('../../step-detail.mjs').StepDetail}}|{kind:'delta',text:string}|{kind:'wait',text:string}|{kind:'summing',on:boolean}|({kind:'end',outcome:'done'|'stopped'|'failed'|'unknown',row?:number,uid?:string,thoughts?:number[]}&TurnLimit)|{kind:'served',served:{provider:string,model:string}}|{kind:'asking',ask:TurnAsk}|{kind:'settled',settled:TurnSettled}|{kind:'steer',steer:TurnSteer}|{kind:'reacted'})} TurnEvent */

// A steer sent into the Turn (#1499, turns/steer.mjs): waiting, landed after a Step, the next Turn, told with an earlier
// one as that Turn, or let go with a stop.
/** @typedef {{id:string,text:string,files?:string[],state:'waiting'|'landed'|'next'|'merged'|'dropped'}} TurnSteer */

// gtmworks's tool that puts the Agent's reaction on a person's message (lib/engine/gtmworks-plugin/reactions.py).
const reactTool='gtmworks_react';
// Events of a Conversation kept for a reader who comes back: its last two Turns, and at most this many.
const keptEvents=2000;
export const add=(chat,event)=>{
 // The key of the send that started the Turn goes on every event of it (#2755), so the live read tells it on each line it
 // relays; it is let go with the Turn's end, and is never sent to the Engine.
 // The model that served a Turn and the message's own line are told after the Turn's end when it was a fast one (served.mjs, send.mjs), once its key was let go: it is read from the Turn's events.
 const key=chat.keys?.get(event.turn)??(event.kind==='served'||event.kind==='sent'?chat.events.findLast(each=>each.turn===event.turn&&each.key)?.key:undefined);
 chat.events.push({n:++chat.n,...event,...(key?{key}:{})});
 if(key&&event.kind==='end') chat.keys.delete(event.turn);
 told(chat,event);
 // When this process last heard the Conversation act (#2050): the lists date the row by it, so a Step or a word heard
 // live counts at once. An event known only from a playback after a drop has no time of its own, and the model a finished
 // Turn was served by and a sent message's uid are no new work: none moves it. One heard live while the missed events were asked for keeps when
 // it was heard.
 const at=event.kind==='served'||event.kind==='uid'?null:chat.heardAt??(chat.replaying?null:Date.now());
 if(at!==null) chat.lastAt=Math.max(chat.lastAt??0,at);
 if(chat.events.length>keptEvents) compact(chat);
 notify(chat);
};
// What a Turn's Steps open to while it is live (#1475) is held up to two million letters in all: each part of one is cut
// on its own (lib/step-detail.mjs), and past this a Step opens once the reply is in, read from the session, so what is
// held for opening cannot crowd out the Turn's own events. shortcut: the size is counted in letters, not bytes held;
// upgrade if a process's memory is measured short.
const detailBudget=2_000_000;
/** @param {any} chat @param {import('../../step-detail.mjs').StepDetail} detail */
const budgeted=(chat,detail)=>{
 const size=[...detail.fields.map(field=>field.text),...detail.links,detail.args,detail.answer,detail.error].reduce((sum,part)=>sum+(part?.length??0),0);
 if(chat.detailed+size>detailBudget) return {};
 chat.detailed+=size;
 return {detail};
};
const notify=chat=>{ for(const listener of chat.listeners) listener(); };
// Past keptEvents, each run of a reply's words in a row, and of its thinking's, becomes one event under the run's last
// number (the thinking's with its last time): a reader coming back reads the whole reply and every Step of the Turn. A run is never joined across the place a reader following now
// has taken its events to (`readers`), so a reader behind is told only words it has not read. Only a Turn of more Steps than that
// loses its oldest Steps; its start is kept while it is open.
function compact(chat) {
 const kept=[]; const cursors=[...chat.readers].map(reader=>reader.seen);
 for(const event of chat.events) {
  const last=kept.at(-1);
  const joined=(event.kind==='delta'||event.kind==='thought')&&last?.kind===event.kind&&last.turn===event.turn&&!cursors.some(seen=>seen>=last.n&&seen<event.n);
  if(joined) kept[kept.length-1]={...event,text:last.text+event.text};
  else kept.push(event);
 }
 if(kept.length>keptEvents) {
  // The open Turn's start stays (#1549): a reader joining later is still told when it began, and that it began.
  const cut=kept.splice(0,Math.min(kept.length-keptEvents,readTo(chat,kept)));
  const start=cut.findLast(event=>event.kind==='turn'&&event.turn===chat.turn);
  if(start) kept.unshift(start);
 }
 chat.events=kept;
}

// How many of `events` from the first every reader following now has taken (`readers`): the most that may be let go, so
// a reader away is still told what it has not read, its Turn's end among it.
function readTo(chat,events) {
 const oldest=Math.min(...[...chat.readers].map(reader=>reader.seen));
 const unread=events.findIndex(event=>event.n>oldest);
 return unread<0?events.length:unread;
}

// One event of a Conversation's live session, once: one the socket already took (a replay after a drop sends it again)
// is left. Only what a person reads is kept: the Turn's start, its tool calls, the reply's words and how it ended, and
// its sub-agents' views.
export function heard(chat,event) {
 const seq=Number(event?.seq);
 if(Number.isSafeInteger(seq)) { if(seq<=chat.seq) return; chat.seq=seq; }
 const payload=event?.payload&&typeof event.payload==='object'?event.payload:{};
 if(typeof event?.type==='string'&&event.type.startsWith('subagent.')) { subagentHeard(chat,event.type,payload); return; }
 // The shelf's (#1508): the to-do list and the goal, and what marks its processes to be read again.
 if(shelfHeard(chat,event?.type,payload)) return;
 // What the Turn does after its wait (a thought, a call, a word, its end) ends the wait line, as Hermes Desktop's does.
 if(progresses.has(event?.type)) { waitIs(chat,''); compactingIs(chat,false); }
 switch(event?.type) {
 // The Engine's status line (#2520): an explained provider wait is told; any other frame is its spinner, which ends one.
 case 'thinking.delta': waitIs(chat,waitOf(payload.text)); return;
 // The Engine folds the session's earlier messages into a summary (kind `compacting`), until it says it is done (`compacted`), its next line or the Turn's own
 // progress: the page says so in place of "Thinking" (#5481), and a steer sent meanwhile waits for the next Turn (steer.mjs, #5168).
 case 'status.update':
  if(payload.kind==='compacting') compactingIs(chat,!!chat.turn); else if(['compacted','lifecycle'].includes(payload.kind)) compactingIs(chat,false);
  return;
 // The box that connects an App, and each change of it (connections.mjs).
 case 'connection.request': cardOpened(chat,payload); return;
 case 'connection.update': cardMoved(chat,payload); return;
 // The Turn read what was steered into it (gtmworks-plugin/steers.py): a Turn that runs no Step after it says so no other way.
 case 'gtmworks.steer_read': steerLands(chat); return;
 // A failure outside a Turn: one while a message waits to begin may be all the Engine says of it (#4183, 22.1).
 case 'error': void unstarted(chat); return;
 case 'message.start':
  begin(chat,chat.replaying&&chat.heardAt===undefined);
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
  // A Turn taken over from a process of an earlier release holds no pieces: its times are not matched to them.
  if(thinking.called) { (thinking.pieces??=[]).push(0); thinking.called=false; }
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
   endThinkingStretch(chat); wordsEnd(chat);
   if(steps.length&&chat.thinking) chat.thinking.called=true;
   // What the Step opens to while it runs (#1475): its arguments, as tool.start gives them.
   for(const {call,tool,preview,label,args} of steps) add(chat,{turn:chat.turn,kind:'step',step:{...withLabel({call,tool,preview,state:'started'},label??null),...clocked(chat),
    ...budgeted(chat,stepDetail({tool,args,ended:false,failed:false,profile:chat.profile}))}});
  } else {
   const steps=chat.calls.get(id);
   if(!steps) return;
   chat.calls.delete(id);
   endThinkingStretch(chat);
   const result=payload.result;
   // Once it ended, what it opens to holds its answer too, and how long it took (#1475).
   const seconds=typeof payload.duration_s==='number'?payload.duration_s:null;
   /** @param {HeldStep} step @param {unknown} answer @param {boolean} failed */
   const opened=(step,answer,failed)=>stepDetail({tool:step.tool,args:step.args,answer,ended:true,failed,seconds,profile:chat.profile});
   // The Step once its call ended (#1640): a failed one also carries the first line of the Engine's error, so its row
   // says why under it without opening. The line is read once for calls that share one answer.
   /** @param {HeldStep} step @param {unknown} answer @param {boolean} failed @param {string|null} error */
   const finished=(step,answer,failed,error)=>{
    const board=failed?null:cardLeft(step.tool,answer);
    return {call:step.call,tool:step.tool,preview:null,state:failed?'failed':'done',...endedNow(chat),...(error?{error}:{}),...board,...budgeted(chat,opened(step,answer,failed))};
   };
   // The Agent's own reaction on a person's message (#4567) is on the message's row by now: a page reads it from there. The
   // Engine's `message.reaction` says so too, on a private Conversation under the stored session's id, which is no live one.
   if(steps.some((/** @type {HeldStep} */ step)=>step.tool===reactTool)) add(chat,{turn:chat.turn,kind:'reacted'});
   // Each call a bridge call carried reads its own answer, as the session's read draws it (lib/engine/sessions.mjs).
   if(name===bridgeCall&&steps.length&&steps[0].call!==id) {
    const answers=answersInside(result,steps[0].batch,steps);
    const whole=failedWhole(result);
    const wholeError=whole?errorLine(result):null;
    steps.forEach((step,index)=>{
     const failed=whole||failedResult(step.tool,answers[index],true);
     const answer=whole?result:answers[index];
     add(chat,{turn:chat.turn,kind:'step',step:finished(step,answer,failed,failed?(whole?wholeError:errorLine(answer)):null)});
    });
    steerLands(chat);
    return;
   }
   // shortcut: the socket's tool.complete carries no failure flag; a tool whose answer is an error is read as failed.
   const failed=!!result&&typeof result==='object'&&(typeof result.error==='string'&&!!result.error||result.success===false);
   const error=failed?errorLine(result):null;
   for(const step of steps) add(chat,{turn:chat.turn,kind:'step',step:finished(step,result,failed,error)});
   // A steer sent into the Turn lands after the Step that ends next (#1499).
   steerLands(chat);
  }
  return;
 }
 case 'message.delta':
  if(chat.turn&&typeof payload.text==='string'&&payload.text) { endThinkingStretch(chat); wordsTold(chat,holdFeed(chat.unsaid??=newHold(),payload.text)); }
  return;
 case 'request.cancel': {
  // The Engine stopped waiting on a request: its time limit, a stop, or an answer from elsewhere. One this process
  // answered is settled already.
  const id=typeof payload.id==='string'?payload.id:'';
  const open=chat.requests.get(id);
  // Settled by this process's own delivery: told with what was delivered.
  if(open?.delivering&&payload.reason==='resolved') settle(chat,id,open.delivering);
  else if(open) settle(chat,id,payload.reason==='timeout'?{permission:{expired:true},signIn:{late:true}}[open.ask.kind]??{closed:true}:{closed:true});
  // One not asked here yet (held while the missed events are read) is never asked: it no longer waits.
  else if(id) noLongerWaits(chat,id);
  return;
 }
 case 'message.complete': {
  // An Agent that could not start ends its Turn with no start (#4183, docs/engine-probes/conversation-socket.md 22.3): the
  // error is the end of the message waiting to begin.
  if(!chat.turn&&payload.status==='error'&&starting(chat)) begin(chat);
  if(!chat.turn) return;
  // An interrupted turn takes the messages queued behind it with it (`_interrupt_session_turn` clears the Engine's
  // queue): they are told ended before it, so its end can name them.
  // A stop this process sent clears only the messages sent before it; one from elsewhere, all of them.
  if(payload.status==='interrupted') letGo(chat,'stopped',chat.stopping?.turn===chat.turn?chat.stopping.at:Infinity);
  // A Turn a provider's rate limit ended may be retried at its reset (#1493); it settles failed, naming no model.
  // A steer still waiting is the Engine's next Turn after a failed one too (#1499), handed on here before `failed` ends the
  // Turn, whose own end then finds none left. shortcut: the probe saw steers after a Turn that ended well only, and the
  // wire fake carries them after a failed one the same way; upgrade if the Engine is seen to drop them on a failure.
  if(payload.status==='error') { chat.settling=null; steersAtEnd(chat,true); failed(chat,payload); return; }
  const outcome=payload.status==='interrupted'?'stopped':'done';
  // A Turn this process stopped is its person's stop (#3194). A stop from elsewhere is not this process's to mark.
  if(chat.stopping?.turn===chat.turn) chat.stopping.heard=outcome;
  if(outcome==='stopped') markStopped(chat);
  // The model that answered a finished Turn is the one its session reports as the Turn settles: the Engine moves a
  // Turn to the Fallback model on the session's agent, so the session.info sent after message.complete names the
  // provider and model that served it (docs/engine-probes/conversation-socket.md, lines 10.1 to 10.5).
  chat.settling=outcome==='done'?chat.turn:null;
  ended(chat,outcome);
  return;
 }
 case 'session.info': {
  // The session's model as the Engine last reported it (#2103): a Fallback move keeps the next Turns on the model that
  // served, and a `/model` move or the next send's pending switch is seen here. The availability check reads this, not
  // the model the session was made with.
  if(typeof payload.model==='string'&&payload.model) chat.model=payload.model;
  if(typeof payload.provider==='string'&&payload.provider) chat.provider=payload.provider;
  if(typeof payload.fast==='boolean') chat.fast=payload.fast;
  // Empty while the session names no level of its own: what was read for it stays (turns/options.mjs readEffort).
  if(payload.reasoning_effort) chat.reasoningEffort=String(payload.reasoning_effort);
  if(typeof payload.show_reasoning==='boolean') chat.showReasoning=payload.show_reasoning;
  const turn=chat.settling;
  if(!turn||payload.running!==false) return;
  chat.settling=null;
  servedBy(chat,turn,payload);
  return;
 }
 default:
 }
}
/** A Turn this process stopped is its person's stop (#3194): the Engine closed it, before it wrote anything, with the
 * bare boundary it also closes a Turn it could not finish with, so gtmworks's plugin marks that boundary as a stop once
 * the Turn has ended (message.complete follows the boundary's write). A stop from elsewhere is not this process's to mark.
 * A Team chat's stop names the watch's own place (team-stop.mjs stopTeamChatTurn); a Conversation's is its own session.
 * The mark is bound to the Turn's own closing row: the Engine's row of the message the Turn answered, when its send was
 * told it, or as a Team chat's Stop read it before it was sent (#3225), so a later Turn's boundary is never taken for it;
 * with no row known the plugin marks nothing. Reads of the session wait for it (read.mjs stopMarked), at most a while: its
 * answer tells the Conversation's listeners, so a live read that waits for it (read.mjs markSettled) lets the page read
 * again, and a Turn first drawn as one that did not finish, its mark late, is drawn stopped (#3233).
 * A Team chat's Stop the Engine was slow to read the row for names it once it lands (`late`, #4595); no row then, no mark.
 * So does a Conversation's whose queued message's row is still being read (`rowRead`): its end is told the row then (#5444).
 * The Turn open now is the one marked, its end not yet told: a Turn whose end came while a Team chat's watch was away is marked as
 * the watch attaches again (#5807, team-stop.mjs lostStopOnAttach). @param {any} chat */
export function markStopped(chat) {
 const ours=chat.stopping?.turn===chat.turn?chat.stopping:null;
 const place=ours?.mark??(ours&&chat.stored?{connection:chat.link.connection,profile:chat.profile,session:chat.stored}:null);
 if(!place) return;
 const after=place.after??chat.rows.get(chat.turn);
 const turn=chat.turn; const reading=!ours?.mark&&after===undefined&&chat.rowRead?.turn===turn?chat.rowRead.read:null;
 const late=place.late??reading?.then(()=>chat.events.findLast((/** @type {any} */ event)=>event.kind==='end'&&event.turn===turn)?.row??null);
 asHolder(()=>{
  const mark=(/** @type {number|undefined} */ row)=>markStop(place.connection,{profile:place.profile,session:place.session,after:row},place.still);
  const marking=(late?late.then((/** @type {number|null} */ row)=>row===null?{state:'unchanged'}:mark(row)):mark(after)).catch(()=>({state:'unreachable'}));
  chat.marking=marking;
  void marking.then(()=>{ if(chat.marking!==marking) return; chat.marking=null; notify(chat); });
 });
}
// A Turn the Engine began: named by the send it answers, in the order the sends were written, or a name of its own.
// `untimed`: begun at a time this process cannot know (played back, or begun before it attached), so no start is kept.
// `self` (#3400): no send of this process waited for it, so the Engine began it itself, as it does to answer a background
// sub-agent's result; a Turn played back is not told so, its send may be another process's.
/** The send whose Turn the Engine begins next on this socket, its Agent still starting: none while a Turn runs, nor one that
 * waits in the gateway's own queue (#2882). @param {any} chat @returns {string|null} */
export const starting=chat=>!chat.turn&&chat.waiting.length&&!chat.forwarded?.has(chat.waiting[0])?chat.waiting[0]:null;
// How long an `error` event is left for the end that follows it (an Agent that could not start) before the Engine is asked.
// A test shortens it.
export const startLost={wait:2000};
// An `error` event came while a message waited to begin (#4183): the Engine may have let it go and say no more (stopped from
// elsewhere, its session taken by another owner). It is asked whether the session still runs; one that does not has no Turn
// to begin, and the message ends failed. An Engine that cannot say changes nothing.
/** @param {any} chat */
async function unstarted(chat) {
 const turn=starting(chat); if(!turn||!chat.stored) return;
 await new Promise(resolve=>{ setTimeout(resolve,startLost.wait).unref?.(); });
 if(starting(chat)!==turn) return;
 // Asked anew: an answer kept from a moment ago may be from before this message.
 chat.link.active=null;
 const running=await runningSessions(chat.link.connection);
 if(!running||running.has(chat.stored)||starting(chat)!==turn) return;
 begin(chat); ended(chat,'failed');
}
export function begin(chat,untimed=false) {
 // A message the Engine dropped has no Turn, and its name is not the one that begins (#5897).
 skipRepeats(chat);
 // Nor is one told so by a process that only follows (#4494): the process that holds may have sent it.
 const self=!chat.waiting.length&&!untimed&&holds();
 // The Turn of a message the Engine took ends the retry it replaces first (#4197), before the send's own answer lets it go.
 if(!self&&chat.retry?.held&&chatOf(chat.conversation)===chat) cancelRetry(chat);
 const turn=chat.waiting.shift()??`t-${randomUUID()}`;
 chat.settling=null;
 chat.sent.delete(turn);
 // A queued message's send was answered with no row: the Engine writes it as the Turn begins, and its history names it.
 const text=chat.queuedText.get(turn); chat.queuedText.delete(turn); chat.forwarded?.delete(turn);
 if(text!==undefined) rowOf(chat,turn,text);
 // The events before the last Turn's start are let go, but none a reader following now has not read: a reader coming
 // back comes for the Turn open and the one before.
 const before=chat.events.findLastIndex(each=>each.kind==='turn');
 if(before>0) chat.events.splice(0,Math.min(before,readTo(chat,chat.events)));
 chat.wait=''; chat.limited=null; chat.turn=turn; chat.turnSince=chat.heardAt??Date.now(); chat.unsaid=null; chat.calls=new Map(); chat.detailed=0; chat.thinking=thinkingFrom(chat.turnSince); chat.turnsBegun=(chat.turnsBegun??0)+1;
 if(untimed) chat.thinking.untimed=true;
 add(chat,{turn,kind:'turn',...(untimed?{}:{at:chat.turnSince}),...(self?{self:/** @type {const} */(true)}:{})});
}
// The Steps one tool call is drawn as, each named with Hermes's own label when it sends one (#1329; v0.23.0
// tui_gateway/tool_progress.py _on_tool_start, `labels`): a direct call to a connected app or an MCP server has one, a
// built-in tool none. Hermes's bridge `tool_call` is one Step for each call it carries, drawn, previewed and labelled as
// the session's read draws them (lib/engine/sessions.mjs), so a Step reads the same live and once the reply is in. The
// raw preview stays beside the label: it is what opening the Step shows. A direct call has the Engine's own preview (`context`); a command's or
// a file's is read from its arguments, as once the reply is in, with its path said.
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
 return [withLabel({call:id,tool:name,preview:(saysPath(name)?previewOf(payload.args,name):null)??cleanPreview(payload.context),position:0,batch:false,args:payload.args},labels.length===1?labelAt(0,name):null)];
}
// The time a Step heard now started; none for one played back, whose start the Engine does not say (#1549).
const endedNow=(/** @type {any} */ chat)=>{ const {at}=clocked(chat); return at===undefined?{}:{endedAt:at}; };
const clocked=(/** @type {any} */ chat)=>chat.heardAt!==undefined?{at:chat.heardAt}:chat.replaying?{}:{at:Date.now()};
/** @template T @param {T} step @param {string|null} label @returns {T&{label?:string}} */
const withLabel=(step,label)=>label?{...step,label}:step;
// How long a Turn thinks (#1487), measured here as the Engine sends it, since the Engine says it nowhere: each stretch of
// thinking runs from the Turn's last other event (its start, a Step's start or end, the reply's words) to its last words
// of thought, and a Turn's time is the sum of its stretches; `pieces` holds the sum between two calls (#5523), a new one
// once a call was made since the last words (`called`). Writing the reply and running a Step are not thinking.
const thinkingFrom=since=>({since,from:/** @type {number|null} */(null),last:0,spent:0,reasoned:false,untimed:false,called:true,pieces:/** @type {number[]} */([])});
// A stretch of thinking ends at the Turn's next other event, which starts the next stretch's clock.
function endThinkingStretch(chat) {
 const thinking=chat.thinking; if(!thinking) return;
 if(thinking.from!==null) { const took=thinking.last-thinking.from; thinking.spent+=took; if(thinking.pieces?.length) thinking.pieces[thinking.pieces.length-1]+=took; thinking.from=null; }
 thinking.since=Date.now();
}
// The reply's words as they are told (#4679): what could still become the Agent's sign that it has nothing to say (`NO_REPLY`,
// lib/silent-reply.mjs) is held (`unsaid`) until it cannot, and what is left is told, or dropped, where the words end: at the
// next call, or at the Turn's end.
const wordsTold=(/** @type {any} */ chat,/** @type {string} */ text)=>{ if(text) add(chat,{turn:chat.turn,kind:'delta',text}); };
const wordsEnd=(/** @type {any} */ chat)=>{ const held=chat.unsaid; chat.unsaid=null; if(held) wordsTold(chat,holdEnd(held)); };
// The end names the Engine's row of the message the Turn answered, when its send was told it (`rows`), why it did not
// finish: the Engine's restart cut it, or a provider's rate limit (`limit`), and how long the Turn thought, when it did.
/** @param {any} chat @param {'done'|'stopped'|'failed'} outcome @param {TurnLimit} [limit] @param {number} [row] */
export function ended(chat,outcome,limit,row) {
 wordsEnd(chat); compactingIs(chat,false);
 // A request still open when its Turn ends no longer waits: it is told closed before the end. One whose delivery was
 // on its way when the Turn went on to finish was taken: the Engine waited on nothing else. A Turn stopped or failed
 // says no such thing, so its request is closed, not answered.
 for(const [id,open] of [...chat.requests]) settle(chat,id,outcome==='done'&&open.delivering?open.delivering:{closed:true});
 // A steer with no Step left to follow is the next Turn; one sent into a Turn stopped or cut is let go with it (#1499).
 steersAtEnd(chat,outcome==='done');
 endThinkingStretch(chat);
 const turn=chat.turn; const thinking=chat.thinking;
 chat.turn=null; chat.turnSince=null; chat.calls=new Map(); chat.stopping=null; chat.thinking=null; chat.wait='';
 endOf(chat,turn,outcome,limit,row??chat.rows.get(turn),thinking?.reasoned&&!thinking.untimed?thinking.pieces:undefined);
}
/** @param {any} chat @param {string} turn @param {'done'|'stopped'|'failed'} outcome @param {TurnLimit} [limit] @param {number} [row] @param {number[]} [thoughts] */
export const endOf=(chat,turn,outcome,limit={},row=chat.rows.get(turn),thoughts=undefined)=>{
 joinedEnd(chat,turn,outcome);
 // The list that named its model is asked again before the next message (model.mjs, #5633).
 if(outcome==='failed') delete chat.confirmed;
 const uid=chat.uids.get(turn);
 chat.rows.delete(turn); chat.uids.delete(turn); chat.sent.delete(turn); chat.queuedText.delete(turn); chat.forwarded?.delete(turn); chat.retries.delete(turn); chat.images.delete(turn);
 add(chat,{turn,kind:'end',outcome,...(row!==undefined?{row}:{}),...(row!==undefined&&uid?{uid}:{}),...limit,...(thoughts?{thoughts}:{})});
};
