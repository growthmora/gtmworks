import 'server-only';
import type { supabase } from './supabase';
import { agentEngine, answerTurn, askedTurn, chooseTurn, openTurn, turnEvents } from './engine/handle.mjs';
import { answerOf, claimAnswer, confirmAnswer, forgetAnswer } from './run-answers.mjs';
import { drawnChoices, liveAskingOf } from './conversation-live.mjs';
import type { PermissionChoice } from './engine.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Refused={error:string,status:number};
// A person steers the open Run of their Conversation whose messages are the Engine's (#878, spec #864): stops it, answers
// its question, or allows or refuses the action it asks to take, each through the Run's own route on the Engine. Checked
// here first: the person may write in the Company (an active Member, not a Viewer), the Conversation is theirs (the row
// is read with their session, which only its person reads), and the Run is one the row holds, so no browser names a Run
// of anyone else's. What the Run waits on is read from its own record on the Engine, never taken from the browser: a pick
// is the index of a choice the Engine offered, and "Always allow" is sent only by a Role that may send it
// (permission_choices: an Owner or a Manager). Nothing of it is stored; the answer delivered is kept in this server's
// memory for a short while only (lib/run-answers.mjs), so the person's other tab shows the card answered as it was. It is
// claimed before it is delivered and confirmed once the Engine took it, so a tab that sees the Engine stop waiting in
// between waits for the outcome rather than show a choice the Engine never took; one claim per card is delivered, and a
// second tab's answer to it is refused as taken. A kept answer is read only for a Run the person's own row holds.
async function openRun(db:Database,{company,conversation,run}:{company:string,conversation:string,run:string}):Promise<{engine:Extract<Awaited<ReturnType<typeof agentEngine>>,{state:'found'}>['engine']}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('agent_id,open_runs').eq('id',conversation).eq('company_id',company).maybeSingle<{agent_id:string|null,open_runs:string[]|null}>();
 if(!found?.agent_id) return {error:'conversationNotFound',status:404};
 if(!found.open_runs?.includes(run)) return {error:'conversationNotRunning',status:409};
 const target=await agentEngine(db,{company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 return {engine:target.engine};
}

type Steer={company:string,conversation:string,run:string};

// Stop is the Run's own stop; its end then reaches the live read, which says the reply was stopped.
export async function stopEngineRun(db:Database,steer:Steer):Promise<{stopped:boolean}|Refused> {
 const open=await openRun(db,steer);
 if('error' in open) return open.error==='conversationNotRunning'?{stopped:false}:open;
 return await open.engine.runs.stop(steer.run)?{stopped:true}:{error:'conversationEngineNotReached',status:502};
}

// Stop of a Turn on the Engine's socket (#1473): the Turn the page follows is the Conversation's open one, as the socket
// holder follows it, and is stopped with the Engine's own stop; its end reaches the live read as a Run's does.
// A name that is not the open Turn is stopped as a Run: one its row still holds from before the switch was turned on.
export async function stopConversationTurn(db:Database,steer:Steer):Promise<{stopped:boolean}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:steer.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('agent_id').eq('id',steer.conversation).eq('company_id',steer.company).maybeSingle<{agent_id:string|null}>();
 if(!found?.agent_id) return {error:'conversationNotFound',status:404};
 if(openTurn(steer.conversation)!==steer.run) return await stopEngineRun(db,steer);
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 // The Turn named, checked again by the holder as it stops: the one checked above may have ended while the Engine was read.
 const stopped=await target.engine.turns.stop({conversation:steer.conversation,turn:steer.run});
 return stopped==='unreachable'?{error:'conversationEngineNotReached',status:502}:{stopped:stopped==='stopped'};
}

// Steer (#1499): the person's words sent into the Conversation's running Turn on the Engine's socket, which the Agent reads
// after its current Step and goes on with, unstopped. Checked as a stop is: the person may write in the Company, the
// Conversation is theirs (the row is read with their session), and the Turn named is the one it has open; the holder
// checks again that it still runs as the words go (lib/engine/turns/steer.mjs). Nothing of it is kept here: the Engine
// keeps the words as the person's own row where they landed.
export async function steerConversationTurn(db:Database,steer:Steer&{text:string}):Promise<{steered:string}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:steer.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('agent_id').eq('id',steer.conversation).eq('company_id',steer.company).maybeSingle<{agent_id:string|null}>();
 if(!found?.agent_id) return {error:'conversationNotFound',status:404};
 if(openTurn(steer.conversation)!==steer.run) return {error:'steerNotRunning',status:409};
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 const steered=await target.engine.turns.steer({conversation:steer.conversation,turn:steer.run,text:steer.text});
 if(steered.state==='steered') return {steered:steered.steer};
 return steered.state==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'steerNotRunning',status:409};
}

// Discard (#1407): the turn the Engine lost in a restart, which holds this Conversation's other messages back, is let go
// with the Engine's own acknowledgement (resolve-unknown, as Hermes Desktop's Discard sends it); the Engine never runs it
// again and runs the messages behind it in order. The browser names only the Run; that it is a lost turn of this
// Conversation is read from the Run's own record on the Engine (its state and its session, against the row's), so no
// browser discards a turn of another person's Conversation on the same Agent. A turn already let go answers as discarded.
export async function discardLostTurn(db:Database,steer:Steer):Promise<{discarded:boolean}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:steer.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('agent_id,hermes_session_id').eq('id',steer.conversation).eq('company_id',steer.company).maybeSingle<{agent_id:string|null,hermes_session_id:string|null}>();
 if(!found?.agent_id||!found.hermes_session_id) return {error:'conversationNotFound',status:404};
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 const read=await target.engine.runs.read(steer.run);
 if(read.state==='unreachable') return {error:'conversationEngineNotReached',status:502};
 if(read.session!==found.hermes_session_id) return {error:'conversationNotFound',status:404};
 // A turn already let go (another tab's Discard, or this one's whose answer was lost) is let go by the row too.
 if(read.state!=='paused'||!read.discardId) {
  if(read.state!=='stopped') return {discarded:false};
  await db.rpc('end_conversation_run',{conversation:steer.conversation,run:steer.run});
  return {discarded:true};
 }
 const discarded=await target.engine.runs.discard?.(steer.run,read.discardId)??'unreachable';
 if(discarded==='unreachable') return {error:'conversationEngineNotReached',status:502};
 // The Engine refused it while the turn was still lost: the person is told, and the note stays.
 if(discarded==='stale') return {error:'conversationFailed',status:409};
 // The row lets the turn go, if it still held it: the Engine ended it.
 await db.rpc('end_conversation_run',{conversation:steer.conversation,run:steer.run});
 return {discarded:true};
}

// An answer to the question the Run waits on: a pick (a choice's index), several picks on a question that takes several,
// or the person's typed words. Another tab's answer, first, answers what that tab sent.
export async function answerEngineRun(db:Database,steer:Steer&{question:string,answer:{pick:number}|{picks:number[]}|{text:string}}):Promise<{state:'answered',answer:string|string[]}|Refused> {
 const open=await openRun(db,steer);
 if('error' in open) return open.error==='conversationNotRunning'?{error:'questionClosed',status:409}:open;
 const read=await open.engine.runs.read(steer.run);
 if(read.state==='unreachable') return {error:'conversationEngineNotReached',status:502};
 const asked=read.state==='running'?read.question:null;
 if(asked?.id!==steer.question) return earlier(steer)??{error:'questionClosed',status:409};
 // A pick names a choice by its place among those the card draws.
 const given=steer.answer; const choices=drawnChoices(asked);
 const text='text' in given?given.text:'pick' in given?choices[given.pick]:asked.multiple?given.picks.map(index=>choices[index]):undefined;
 if(text===undefined||(Array.isArray(text)&&(text.some(each=>each===undefined)||new Set(text).size!==text.length))) return {error:'conversationFailed',status:400};
 if(!claimAnswer(steer.run,steer.question,{answer:text})) return earlier(steer)??{error:'questionTaken',status:409};
 const delivered=await open.engine.runs.answer(steer.run,steer.question,text);
 if(delivered==='answered') { confirmAnswer(steer.run,steer.question); return {state:'answered',answer:text}; }
 forgetAnswer(steer.run,steer.question);
 return delivered==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'questionClosed',status:409};
}
// Another tab's answer still on its way is refused as taken; the card's live read settles it once delivered.
const earlier=({run,question}:{run:string,question:string})=>{ const kept=answerOf(run,question); return kept==='claimed'?{error:'questionTaken',status:409}:kept&&'answer' in kept?{state:'answered' as const,answer:kept.answer}:null; };

// A choice on the request the Run waits on, one the Engine offered and the person's Role may send. A request the Engine
// no longer waits on answers the choice another tab made, or, with none, not allowed: the Engine refuses an action
// nobody allowed. One of a Run the row no longer holds is closed.
export type PermitOutcome={state:'decided',choice:PermissionChoice,at:string,first:boolean}|{state:'closed',first:false};
export async function permitEngineRun(db:Database,steer:Steer&{permission:string,choice:PermissionChoice}):Promise<PermitOutcome|Refused> {
 const {data:may}=await db.rpc('permission_choices',{c:steer.company});
 if(!((may as PermissionChoice[]|null)??[]).includes(steer.choice)) return {error:'conversationNotAllowed',status:403};
 const open=await openRun(db,steer);
 const at=new Date().toISOString();
 // Another tab's choice still on its way is not yet an outcome: the press is refused to be pressed again, and the
 // card's live read settles it once that delivery is known.
 const lapsed=():PermitOutcome|Refused=>{ const kept=answerOf(steer.run,steer.permission); return kept==='claimed'?{error:'permissionFailed',status:409}:{state:'decided',choice:kept&&'choice' in kept?kept.choice:'deny',at,first:false}; };
 if('error' in open) return open.error==='conversationNotRunning'?{error:'permissionClosed',status:409}:open;
 const read=await open.engine.runs.read(steer.run);
 if(read.state==='unreachable') return {error:'conversationEngineNotReached',status:502};
 const asked=read.state==='running'?read.permission:null;
 if(asked?.id!==steer.permission) return lapsed();
 if(!asked.choices.includes(steer.choice)) return {error:'conversationFailed',status:400};
 // "Always allow" writes the Agent's standing permissions, a list the Engine's settings route replaces whole (#1125). It
 // is handed to the Engine only under the Agent's hold, the one a revoke takes while it reads and writes that list
 // (begin_permission_delivery, ADR 0036's note of 2026-11-29): while a revoke holds it, the press is refused and nothing
 // is delivered or recorded; while it is being delivered, a revoke of the Agent waits. The hold ends once the Engine
 // answered; one whose answer never came is left to run out by itself (a minute), as the choice may still land.
 // Another tab's claim on the card is answered first, as ever; a claim this press cannot deliver is let go.
 if(!claimAnswer(steer.run,steer.permission,{choice:steer.choice})) return lapsed();
 const held=steer.choice==='always'?await holdAgent(db,steer):null;
 if(held&&'error' in held) { forgetAnswer(steer.run,steer.permission); return held; }
 let mayStillLand=false;
 try {
  // An always answer comes back with the entries the Engine kept for it, read from the Agent's list around the answer
  // (#1188): a flagged command's request names none.
  const always=steer.choice==='always'?await open.engine.runs.permitAlways(steer.run,steer.permission):null;
  const delivered=always?always.state:await open.engine.runs.permit(steer.run,steer.permission,steer.choice);
  if(delivered==='answered') {
   confirmAnswer(steer.run,steer.permission);
   // Who allowed the command for good is the person's own record (#166, ADR 0033): kept once the Engine took it, as
   // the entries the Engine kept and those the request named, before the hold ends, so a revoke after it writes them
   // back. One that cannot be written leaves the standing entry unnamed, and the choice stands.
   const allows=[...new Set([...(always?.kept??[]),...(asked.allows??[])])].filter(key=>!key.includes('\u0000')&&key.toWellFormed()===key);
   if(always&&allows.length) await db.rpc('record_permission_allowed',{c:steer.company,conversation:steer.conversation,entries:allows}).then(()=>{},()=>{});
   return {state:'decided',choice:steer.choice,at,first:true};
  }
  forgetAnswer(steer.run,steer.permission);
  mayStillLand=delivered==='unreachable';
  return mayStillLand?{error:'conversationEngineNotReached',status:502}:lapsed();
 } finally {
  if(held&&!mayStillLand) await db.rpc('end_permission_delivery',{c:steer.company,conversation:steer.conversation,held:held.until}).then(()=>{},()=>{});
 }
}
// The Agent's hold for one Always allow: the time it lasts until, or the refusal. Another holder is a revoke, or another
// Always allow of the Agent being delivered; the person tries again in a moment.
async function holdAgent(db:Database,steer:Steer):Promise<{until:string}|Refused> {
 const {data,error}=await db.rpc('begin_permission_delivery',{c:steer.company,conversation:steer.conversation});
 if(error) return error.code==='42501'?{error:'conversationNotAllowed',status:403}:{error:'permissionFailed',status:503};
 return typeof data==='string'?{until:data}:{error:'permissionRevokeBusy',status:409};
}

// The Engine's question and Permission request of a Turn on its socket (#1484): read from the socket holder of this
// process, which keeps what the Turn waits on (lib/engine/turns.mjs), never from the browser. The checks are a Run's: the
// person may write in the Company, the Conversation is theirs (the row is read with their session), and the Turn named
// is the one the Conversation has open; a pick names a choice by its place among those the card draws, and a choice is
// one the request offered and the person's Role may send (permission_choices: "Always allow" for an Administrator or a
// Manager). The holder delivers one answer per request; a second tab's is refused as taken.
type Given={pick:number}|{picks:number[]}|{text:string}|{skip:true};
async function ownTurn(db:Database,{company,conversation,run}:Steer):Promise<true|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await db.from('conversations').select('id').eq('id',conversation).eq('company_id',company).maybeSingle();
 if(!found) return {error:'conversationNotFound',status:404};
 return openTurn(conversation)===run?true:{error:'conversationNotRunning',status:409};
}
// Whether the Conversation's open Turn on the socket is the one named: a name that is not is a Run's, answered on its own route.
export const turnNamed=(conversation:string,run:string)=>openTurn(conversation)===run;

// An answer to the question the Turn waits on: for a question of one part, a pick, several picks or the person's words;
// for one of several parts (`parts`), one of those or a skip for each part, in its order, at least one answered.
export async function answerConversationTurn(db:Database,steer:Steer&{question:string,answer:Given|{parts:Given[]}}):Promise<{state:'answered',answer:string|string[]|(string|string[]|null)[]}|Refused> {
 const own=await ownTurn(db,steer);
 if(own!==true) return own.error==='conversationNotRunning'?{error:'questionClosed',status:409}:own;
 const asked=askedTurn({conversation:steer.conversation,turn:steer.run,request:steer.question});
 const card=asked?liveAskingOf(steer.run,asked,[]):null;
 if(!asked||asked.kind!=='question'||card?.kind!=='question') return {error:'questionClosed',status:409};
 const parts=card.parts??[{text:card.text,choices:card.choices,multiple:card.multiple}];
 const given='parts' in steer.answer?steer.answer.parts:[steer.answer];
 if(given.length!==parts.length) return {error:'conversationFailed',status:400};
 const answers=given.map((each,at):string|string[]|null|undefined=>{
  const part=parts[at];
  if('skip' in each) return parts.length>1?null:undefined;
  if('text' in each) return part.multiple?[each.text]:each.text;
  if('pick' in each) return part.choices[each.pick];
  if(!part.multiple||new Set(each.picks).size!==each.picks.length) return undefined;
  const picked=each.picks.map(index=>part.choices[index]);
  return picked.some(pick=>pick===undefined)?undefined:picked as string[];
 });
 if(answers.some(answer=>answer===undefined)||answers.every(answer=>answer===null)) return {error:'conversationFailed',status:400};
 const delivered=await answerTurn({conversation:steer.conversation,turn:steer.run,request:steer.question,answers:answers as (string|string[]|null)[]});
 if(delivered==='answered') return {state:'answered',answer:parts.length>1?answers as (string|string[]|null)[]:answers[0] as string|string[]};
 return delivered==='taken'?{error:'questionTaken',status:409}:delivered==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'questionClosed',status:409};
}

// A choice on the Permission request the Turn waits on. "For the rest of this Conversation" is the Engine's own `session`
// choice: its session is the Conversation's, so the same rule is not asked again in it, and is in another. "Always allow"
// is kept by the Engine on the Agent's own profile, under the Agent's hold as a Run's is, and who allowed it is the
// person's record, named by the rule keys the request carried (tools/approval.py _persist_choice saves those). A request
// the Engine no longer waits on answers the choice it settled with, or not allowed.
export async function permitConversationTurn(db:Database,steer:Steer&{permission:string,choice:PermissionChoice}):Promise<PermitOutcome|Refused> {
 const {data:may}=await db.rpc('permission_choices',{c:steer.company});
 if(!((may as PermissionChoice[]|null)??[]).includes(steer.choice)) return {error:'conversationNotAllowed',status:403};
 const own=await ownTurn(db,steer);
 if(own!==true) return own.error==='conversationNotRunning'?{error:'permissionClosed',status:409}:own;
 const at=new Date().toISOString();
 const lapsed=():PermitOutcome=>{
  const settled=turnEvents(steer.conversation,0).findLast(event=>event.kind==='settled'&&event.settled.id===steer.permission);
  // A request closed by a stop or a failure has no known outcome: closed, not refused. Past the Engine's limit it is not
  // allowed, as today.
  if(settled?.kind==='settled'&&'closed' in settled.settled) return {state:'closed',first:false};
  const choice=settled?.kind==='settled'&&'choice' in settled.settled?settled.settled.choice:'deny';
  return {state:'decided',choice,at,first:false};
 };
 const asked=askedTurn({conversation:steer.conversation,turn:steer.run,request:steer.permission});
 if(!asked) return lapsed();
 if(asked.kind!=='permission'||!asked.choices.includes(steer.choice)) return {error:'conversationFailed',status:400};
 const held=steer.choice==='always'?await holdAgent(db,steer):null;
 if(held&&'error' in held) return held;
 let mayStillLand=false;
 try {
  const delivered=await chooseTurn({conversation:steer.conversation,turn:steer.run,request:steer.permission,choice:steer.choice});
  if(delivered==='answered') {
   const allows=asked.keys.filter(key=>!key.includes('\u0000')&&key.toWellFormed()===key);
   if(steer.choice==='always'&&allows.length) await db.rpc('record_permission_allowed',{c:steer.company,conversation:steer.conversation,entries:allows}).then(()=>{},()=>{});
   return {state:'decided',choice:steer.choice,at,first:true};
  }
  if(delivered==='taken') return {error:'permissionFailed',status:409};
  mayStillLand=delivered==='unreachable';
  return mayStillLand?{error:'conversationEngineNotReached',status:502}:lapsed();
 } finally {
  if(held&&!mayStillLand) await db.rpc('end_permission_delivery',{c:steer.company,conversation:steer.conversation,held:held.until}).then(()=>{},()=>{});
 }
}
