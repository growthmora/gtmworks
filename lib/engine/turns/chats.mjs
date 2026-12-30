import { held } from '../../open-turns.mjs';
import { following } from './socket.mjs';
import { subagentWorking } from './subagents.mjs';

// The Conversations this process holds (#1753): each one's record of its Turns, found by gtmworks's own id, the oldest
// let go past keptChats, and the order sends and stops are written in.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// Conversations kept in memory: past this many, those with no Turn open and no reader are let go, the oldest first. One
// let go is opened again on its next act.
const keptChats=500;
// The order sends and stops are written to the socket in, which is the order the Engine takes them in: each takes the
// next number (`nextWrite`).
let written=0;
export const nextWrite=()=>++written;

// The shelf's number before its session's first change: what a page that read no shelf yet has seen (#3925).
export const noShelfSeen=0;
/** The chat's shelf above the box changed: a reader waiting on it is told by its number. @param {any} chat */
export const shelfMoved=chat=>{ chat.shelfSeen=(chat.shelfSeen??noShelfSeen)+1; };

// A Conversation's record, read where the holder keeps it (lib/open-turns.mjs), so a reader loads no socket.
export { chatOf } from '../../open-turns.mjs';

// The Conversation kept as the newest, and the oldest let go past keptChats while they have no Turn open and no reader.
export function keep(conversation,chat) {
 held.chats.delete(conversation); held.chats.set(conversation,chat);
 for(const [id,old] of held.chats) {
  if(held.chats.size<=keptChats) return;
  if(following(old)||subagentWorking(old)||old.background||old.retry||old.limited?.at>Date.now()||old.listeners.size||old.readers.size) continue;
  held.chats.delete(id); held.of.delete(id);
  if(old.link.byLive.get(old.live)===old) old.link.byLive.delete(old.live);
 }
}

// A Conversation as this process holds it on a link, before its session is open; what a chat held on another link already
// had (its events, retry, rows, readers and sub-agents) is carried over (`known`).
/** @param {string} conversation @param {any} link @param {string} profile @param {any} [known] */
export const newChat=(conversation,link,profile,known=undefined)=>({conversation,link,profile,model:known?.model??'',provider:known?.provider??'',stored:'',made:'',live:'',epoch:null,attached:false,recovering:false,seq:0,n:known?.n??0,lastAt:known?.lastAt??0,events:known?.events??[],
 turn:null,settling:null,waiting:[],staged:[],uncertain:known?.uncertain??null,images:new Map(),retry:known?.retry??null,limited:known?.limited??null,wait:'',retries:known?.retries??new Set(),sent:new Map(),keys:known?.keys??new Map(),queuedText:new Map(),forwarded:new Set(),stopping:null,steering:[],steered:known?.steered??new Map(),writer:known?.writer,askers:known?.askers??new Map(),claims:known?.claims??new Set(),unsentFiles:new Map(),calls:new Map(),detailed:0,requests:new Map(),settledRequests:new Set(),rows:known?.rows??new Map(),uids:known?.uids??new Map(),rowHooks:known?.rowHooks??new Map(),lost:new Map(),buffer:null,attaching:null,listeners:known?.listeners??new Set(),readers:known?.readers??new Set(),
 subs:known?.subs??new Map(),subsSeen:known?.subsSeen??0,turnsBegun:known?.turnsBegun??0,subsEndedAt:known?.subsEndedAt??0,
 fast:known?.fast??false,reasoningEffort:known?.reasoningEffort??'',effortChosen:known?.effortChosen,showReasoning:known?.showReasoning??false});

/**
 * A model as `/model` takes it, for one session alone: without `--session` the Engine writes it into the profile where that says a
 * switch is kept, or names no default model (#5604). `effort` goes with it, as the Engine reads a new model's level from the Agent's
 * configuration: the one a person chose for this chat (`effortChosen`) would be left behind with the old model. A chat given none
 * carries none, or a later change of the Agent's level would not reach it. What the Engine reports cannot tell the two apart: a
 * session keeps the level it was built with when the Agent's changes.
 * @param {string} model @param {string} provider @param {string|null|undefined} effort
 */
export const modelWords=(model,provider,effort)=>`${model} --provider ${provider} --session${effort?` --reasoning ${effort}`:''}`;

/** @param {unknown} value */
export const textOf=value=>typeof value==='string'?value:'';

/** Until the chat's next event, or `until`, looking again each second, as a socket lost tells no listener. @param {any} chat @param {number} until */
export const nextChange=(chat,until)=>new Promise(resolve=>{
 const done=()=>{ chat.listeners.delete(done); clearTimeout(timer); resolve(undefined); };
 const timer=setTimeout(done,Math.max(0,Math.min(until-Date.now(),1000))); timer.unref?.();
 chat.listeners.add(done);
});
