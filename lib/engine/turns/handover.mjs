import { held } from '../../open-turns.mjs';
import { within } from './asked-row.mjs';
import { newChat, nextWrite } from './chats.mjs';
import { watchQueued } from './dropped.mjs';
import { answerLost } from './send.mjs';
import { keepRow } from './message-rows.mjs';
import { cancelRetry, movedWriter, newRetry, schedule } from './retry.mjs';
import { attach, attachAgain, attaching, bind, catchUp, resumeSession } from './resume.mjs';
import { following, linkKey, linkOf, ready } from './socket.mjs';
import { subagentWorking } from './subagents.mjs';
import { endLater, openWatch } from './watch.mjs';

// The Turns passed from one web process to another (#4494, ADR 0081; who may act is lib/holding.mjs, the asking between
// the two is lib/takeover.mjs). The process that takes attaches its own socket to each session a Turn runs on while the
// other still acts (`warmTurns`), then is given what the other holds in memory, once (`giveTurns`, `takeTurns`), and asks
// the Engine what each session sent after the last event in it. So a Turn keeps its name, its times and its first words,
// also past the 512 events the Engine keeps, and its requests, queued messages and scheduled retry go with it. Nothing of
// it is stored, and no key or address of an Engine is in it: a socket is named by `linkKey`, which each process works out.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The record's shape. A process given another one takes nothing. */
export const recordFormat=1;
// What a Conversation's record carries. Every field newChat makes is in one of these two lists
// (tests/takeover.test.mjs), so a new one is put on a side by whoever adds it.
export const carried=['profile','model','provider','stored','made','live','epoch','seq','n','lastAt','events','turn','settling','waiting','staged','uncertain','images','limited','wait','retries','keys','queuedText','forwarded','steering','writer','askers','unsentFiles','calls','detailed','requests','settledRequests','rows','uids','lost','subs','subsSeen','turnsBegun','subsEndedAt','fast','reasoningEffort','effortChosen','showReasoning'];
// Told in its own way below, or the process's own: its sockets, its readers and what is under way in it.
export const notCarried=['conversation','link','attached','recovering','retry','sent','stopping','steered','claims','rowHooks','buffer','attaching','listeners','readers'];
// Set on a Conversation once there is something to keep.
export const later=['joined','compacting','turnSince','thinking','unsaid','background','backgroundParent','backgrounds','todos','todoRevision','goal','shelfSeen','standing','team','modelMoved'];
// Set on a Conversation while something is under way in the process that does it, or known to it for a few minutes (`confirmed`): never carried.
export const underWay=['checking','submitting','unanswered','marking','moved','heardAt','replaying','rowRead','confirmed'];
// A Conversation with nothing under way: its reply is read from the session, so its words and Steps are left out.
const quietKinds=new Set(['turn','end','served','sent','uid','steer','joined']);

const packed=(/** @type {string} */ _key,/** @type {any} */ value)=>value instanceof Map?{$map:[...value]}:value instanceof Set?{$set:[...value]}:value;
const unpacked=(/** @type {string} */ _key,/** @type {any} */ value)=>Array.isArray(value?.$map)?new Map(value.$map):Array.isArray(value?.$set)?new Set(value.$set):value;
/** A record as the text one process sends another, Maps and Sets included. @param {unknown} record */
export const packRecord=record=>JSON.stringify(record,packed);
/** @param {string} text @returns {any} */
export const unpackRecord=text=>JSON.parse(text,unpacked);

const busy=(/** @type {any} */ chat)=>!!following(chat)||subagentWorking(chat);
const conversations=()=>[...held.chats].filter(([,chat])=>!chat.team);
/** Whether this process hears the Conversation's session. One with nothing under way too: the Engine begins Turns of its own
 * there (a goal's next, a background process's end). */
const heard=(/** @type {any} */ chat)=>!!chat.stored&&!!chat.live&&(chat.attached||busy(chat));
/** The sessions a process that takes over attaches to first, each by its socket's key, those at work before the others.
 * @returns {{link:string,profile:string,stored:string}[]} */
export const heldSessions=()=>conversations().sort(([,a],[,b])=>Number(busy(b))-Number(busy(a))).flatMap(([,chat])=>heard(chat)?[{link:chat.link.key,profile:chat.profile,stored:chat.stored}]:[]);

/** A promise's value when it has settled, else undefined. @param {Promise<any>} promise */
export const settledValue=promise=>Promise.race([promise.catch(()=>undefined),new Promise(resolve=>setImmediate(resolve))]);

/** @param {any} chat */
async function chatRecord(chat) {
 /** @type {Record<string,any>} */
 const record={heard:heard(chat)};
 for(const field of [...carried,...later]) if(chat[field]!==undefined) record[field]=chat[field];
 if(!busy(chat)) record.events=chat.events.filter((/** @type {{kind:string}} */ event)=>quietKinds.has(event.kind));
 if(chat.retry) record.retry={turn:chat.retry.turn,at:chat.retry.at,row:chat.retry.row,uid:chat.retry.uid,images:chat.retry.images};
 // The order the sends and the stop were written in, which says what the Engine's stop let go of (send.mjs letGo).
 const stopping=chat.stopping;
 record.written=[...chat.sent].map(([turn,at])=>({turn,at})).concat(stopping?[{turn:null,at:stopping.at}]:[]).sort((a,b)=>a.at-b.at).map(({turn})=>turn);
 if(stopping) record.stopping={turn:stopping.turn,...(stopping.mark?{mark:{profile:stopping.mark.profile,session:stopping.mark.session,after:stopping.mark.after}}:{})};
 record.steered=[];
 for(const [key,answer] of chat.steered) { const done=await settledValue(answer); if(done?.state==='steered') record.steered.push([key,done]); }
 // Who wrote a message, told to the database once the Engine's row of it, and its uid, are known (lib/conversation-start.mjs),
 // and the message each one sent again at a limit's reset was, whose writer goes with it (retry.mjs, #4482).
 record.writers=[...chat.rowHooks].flatMap(([turn,hook])=>hook.writer?[[turn,hook.writer]]:[]);
 record.moved=[...chat.rowHooks].flatMap(([turn,hook])=>hook.from?[[turn,hook.from]]:[]);
 return record;
}
// How long for (ms): well under the time a record has to be taken in (lib/takeover.mjs `lease`).
const rowWait=300;
/** What this process holds of its Turns, once nothing of its own is under way. */
export async function giveTurns() {
 // A message's row still being read is waited for a moment (#5444): the one that takes is told the row, not that it is being read.
 await Promise.all(conversations().map(([,chat])=>chat.rowRead&&within(chat.rowRead.read,rowWait,undefined)));
 const chats=[];
 for(const [conversation,chat] of conversations()) chats.push({conversation,link:chat.link.key,of:held.of.get(conversation)??null,chat:await chatRecord(chat)});
 const watches=[];
 for(const watch of held.watches?.values()??[]) watches.push({agent:watch.agent,company:watch.company,profile:watch.connection.profile,link:linkKey(watch.connection),
  generation:watch.generation,running:watch.running,settledAt:watch.settledAt,session:watch.session,answered:watch.answered,prompts:watch.prompts,chat:await chatRecord(watch.chat)});
 return {chats,watches};
}

// The Engine queues at most 256 calls of one socket (docs/engine-probes/conversation-socket.md, section 8).
const atOnce=16;
/** `act` for each of `list`, a few at a time, in order. @template T @param {T[]} list @param {(each:T)=>Promise<unknown>} act */
async function eachOf(list,act) {
 const left=[...list];
 await Promise.all(Array.from({length:atOnce},async()=>{ for(let each=left.shift();each!==undefined;each=left.shift()) await act(each); }));
}
/** @typedef {{address:string,key:string,managementAddress?:string}} Place where an Engine answers, by the key of its socket */
/** This process's own socket attached to each of `sessions`, so what they send reaches it from here on. A session, or an
 * Engine, that does not answer is left for `takeTurns`. @param {Map<string,Place>} places @param {ReturnType<typeof heldSessions>} sessions */
export async function warmTurns(places,sessions) {
 await eachOf(sessions,async({link:key,profile,stored})=>{
  const place=places.get(key); if(!place) return;
  const link=linkOf(place);
  if(!await ready(link)) return;
  const resumed=await resumeSession(link,stored,profile).catch(()=>null);
  if(typeof resumed?.session_id==='string') (link.warm??=new Map()).set(stored,resumed.session_id);
 });
}

/** @param {any} chat @param {any} record @param {any} link @param {(writer:any)=>(row:number,uid?:string)=>unknown} written */
function fill(chat,record,link,written) {
 for(const field of [...carried,...later]) if(record[field]!==undefined) chat[field]=record[field];
 for(const turn of record.written) { const at=nextWrite(); if(turn===null) record.stopping.at=at; else chat.sent.set(turn,at); }
 if(record.stopping) {
  const {turn,at,mark}=record.stopping;
  chat.stopping={turn,at,...(mark?{mark:{...mark,connection:link.connection}}:{})};
 }
 if(record.retry) chat.retry={...newRetry(record.retry.at,record.retry.row,record.retry.images,record.retry.uid),turn:record.retry.turn};
 chat.steered=new Map(record.steered.map((/** @type {[string,any]} */ [key,done])=>[key,Promise.resolve(done)]));
 for(const [turn,writer] of record.writers) chat.rowHooks.set(turn,Object.assign(written(writer),{writer}));
 // Absent from a process of a build before it.
 for(const [turn,from] of record.moved??[]) chat.rowHooks.set(turn,movedWriter(chat.conversation,from));
}
/** @param {any} link @param {any} chat @param {boolean} warm */
async function catchUpWith(link,chat,warm) {
 if(!warm) return attach(link,chat);
 // Live events wait behind the missed ones from this same moment, so none is taken before them.
 chat.buffer=[]; bind(link,chat,chat.live);
 await catchUp(link,chat);
}
/**
 * The Turns of another process taken into this one, which follows them from the last event in the record; it acts for
 * them once it holds (`holdTurns`). Answers how many could not be placed (a Company whose Engine is not known here), and
 * when each has what it missed (`caught`).
 * @param {Map<string,Place>} places @param {Awaited<ReturnType<typeof giveTurns>>} record
 * @param {(writer:any)=>(row:number,uid?:string)=>unknown} written records who wrote a message once its row is known
 */
export function takeTurns(places,record,written) {
 let unplaced=0; const working=/** @type {(()=>Promise<unknown>)[]} */([]); const quiet=/** @type {(()=>Promise<unknown>)[]} */([]);
 const taken=new Set(record.chats.map(({conversation})=>conversation));
 // What this process followed that the other holds no more (it takes back what it gave, once) is let go.
 for(const [conversation,chat] of conversations()) if(!taken.has(conversation)) {
  held.chats.delete(conversation); held.of.delete(conversation);
  if(chat.link.byLive.get(chat.live)===chat) chat.link.byLive.delete(chat.live);
 }
 for(const {conversation,link:key,of,chat:given} of record.chats) {
  const place=places.get(key); if(!place) { unplaced++; continue; }
  const link=linkOf(place); const before=held.chats.get(conversation);
  const chat=newChat(conversation,link,given.profile,before?{listeners:before.listeners,readers:before.readers}:undefined);
  fill(chat,given,link,written);
  // Told before the record is laid over it: a session this process already hears needs only what it missed.
  const warm=!!link.socket&&chat.epoch===link.epoch&&(link.warm?.get(chat.stored)===chat.live||before?.attached===true&&before.live===chat.live);
  if(before&&link.byLive.get(before.live)===before) link.byLive.delete(before.live);
  held.chats.set(conversation,chat); if(of) held.of.set(conversation,of);
  if(chat.background) (link.backgrounds??=new Map()).set(chat.background,conversation);
  if(!given.heard) continue;
  link.byLive.set(chat.live,chat);
  // An Engine that does not answer now holds up no other: its sessions are attached once its socket opens (attachAgain).
  if(link.socket&&link.epoch) (busy(chat)?working:quiet).push(()=>chat.link===link&&held.chats.get(conversation)===chat&&!chat.attached&&!chat.attaching?attaching(chat,catchUpWith(link,chat,warm)).catch(()=>{ chat.attached=false; }):Promise.resolve());
 }
 for(const given of record.watches) {
  const place=places.get(given.link); if(!place) { unplaced++; continue; }
  const watch=openWatch({...place,profile:given.profile},{agent:given.agent,company:given.company});
  fill(watch.chat,given.chat,{connection:{...place,profile:given.profile}},written);
  for(const field of ['generation','running','settledAt','session','answered','prompts']) watch[field]=given[/** @type {'generation'} */(field)];
  // Its readers are on their way here; it is let go like any other when none comes.
  endLater(watch,10000);
 }
 // Those at work first; a Conversation with nothing under way is heard again a moment later, with what it missed.
 const caught=eachOf(working,act=>act()); void caught.then(()=>eachOf(quiet,act=>act()));
 return {unplaced,caught};
}

/** This process holds the Turns from here on. `before`: what it was. One that gave them, and takes them back because the
 * process that took is gone, does not know what was cancelled there meanwhile: a scheduled retry ends, as it does when
 * gtmworks starts again (retry.mjs), and is never sent against the person's word. @param {import('../../holding.mjs').Phase} before */
export function holdTurns(before) {
 for(const [,chat] of conversations()) {
  if(before==='follower') { chat.limited=null; cancelRetry(chat); }
  else if(chat.retry&&!chat.retry.timer&&!chat.retry.held) schedule(chat,chat.retry);
  // The wait for a message whose answer was lost was the other process's own.
  if(before==='claiming') for(const [turn,end] of [...chat.lost]) answerLost(chat,turn,end);
  // So was the limit of one the Engine answered `queued` (#5897).
  if(before==='claiming') for(const turn of chat.waiting) if(chat.queuedText.has(turn)) void watchQueued(chat,turn);
  // So was the question for a message's uid (#4477).
  if(before==='claiming') for(const [turn,row] of [...chat.rows]) if(!chat.uids.has(turn)) keepRow(chat,turn,row);
 }
 for(const link of held.links.values()) if([...link.byLive.values()].some(chat=>!chat.attached&&busy(chat))) void ready(link).then(open=>open?attachAgain(link):false);
}
/** This process gave the Turns: it follows them, and lets go of what only the one that holds may do. */
export function followOnly() {
 for(const [,chat] of conversations()) { clearTimeout(chat.retry?.timer); chat.retry=null; chat.limited=null; chat.stopping=null; chat.rowHooks.clear(); }
}
