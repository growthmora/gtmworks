import 'server-only';
import type { supabase } from './supabase';
import { agentEngine, answerTurn, armRetry, askedTurn, chooseTurn, followTurns, giveSignIn, leaveBox, openTurn, steeredBefore, turnEvents, turnsWriter } from './engine/handle.mjs';
import { joinsWithoutRight } from './conversation-start.mjs';
import { letCopiesGo, oneSendAtATime, prepareAttachments, referenceEngine } from './conversation-references.mjs';
import { liveAskingOf } from './conversation-live.mjs';
import { choicesFor, isBuild } from './asked-build.mjs';
import { buildPressUnread, logBuildPress } from './asked-build-log.mjs';
import type { PermissionChoice } from './engine.mjs';
import { outsideAssistantMark } from './outside-assistant-mark.mjs';
import { answerAlone } from './attachments.mjs';
import { withCarried, type CarriedRef } from './carried-boards.mjs';
import { linkedChatLines } from './conversation-links.mjs';
import type { AnswerWith } from './conversations';
import { carriedFor } from './carried-check.mjs';

type Database=Awaited<ReturnType<typeof supabase>>;
type Refused={error:string,status:number};
// A person steers the open Turn of their Conversation (#878, #1473): stops it, steers it, answers its question, or
// allows or refuses the action it asks to take, each through the socket holder of this process (lib/engine/turns.mjs).
// Checked here first: the person may write in the Company (an active Member, not a Viewer), the Conversation is theirs
// (the row is read with their session, which only its person reads), and the Turn named is the one it has open, so no
// browser names a Turn of anyone else's. What the Turn waits on is read from the holder, never taken from the browser.

type Steer={company:string,conversation:string,run:string,person?:string};
// A Conversation's row that the person may act on (#3903): its owner's or a Company Administrator's. `missing` and a
// failed read both answer not found here, as the owner-filtered read did before.
export async function ownRow<T extends object>(db:Database,{company,conversation,person,columns}:{company:string,conversation:string,person?:string,columns:string}):Promise<{data:T|null}> {
 const select=columns.includes('person_id')?columns:`${columns},person_id`;
 const {data,error}=await Promise.resolve(db.from('conversations').select(select).eq('id',conversation).eq('company_id',company).maybeSingle()).catch(()=>({data:null,error:true}));
 if(error||!data) return {data:null};
 const row=data as unknown as T&{person_id?:string};
 if(typeof row.person_id==='string'&&row.person_id!==person) {
  const {data:admin,error:gate}=await db.rpc('is_company_owner',{c:company});
  if(gate||admin!==true) return {data:null};
 }
 return {data:row};
}

// Stop of a Turn (#1473): the Turn the page follows is the Conversation's open one, as the socket holder follows it, and
// is stopped with the Engine's own stop; its end reaches the live read. A name that is not the open Turn stops nothing.
export async function stopConversationTurn(db:Database,steer:Steer):Promise<{stopped:boolean}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:steer.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await ownRow<{agent_id:string|null}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id'});
 if(!found?.agent_id) return {error:'conversationNotFound',status:404};
 if(openTurn(steer.conversation)!==steer.run) return {stopped:false};
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 // The Turn named, checked again by the holder as it stops: the one checked above may have ended while the Engine was read.
 const stopped=await target.engine.turns.stop({conversation:steer.conversation,turn:steer.run});
 return stopped==='unreachable'?{error:'conversationEngineNotReached',status:502}:{stopped:stopped==='stopped'};
}

// Retry at the reset (#2520): a Turn a provider's rate limit ended, whose reset is a day or more away, is not retried on its
// own. The person's press schedules it for the reset, as a near limit's is, and its name is the Conversation's open Turn
// until it begins. Checked as a stop is: the person may write in the Company and the Conversation is theirs.
export async function armConversationRetry(db:Database,arm:{company:string,conversation:string,reset?:number,person?:string}):Promise<{retry:{run:string,in:number}}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:arm.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await ownRow<{id:string}>(db,{company:arm.company,conversation:arm.conversation,person:arm.person,columns:'id'});
 if(!found) return {error:'conversationNotFound',status:404};
 const armed=armRetry(arm.conversation,arm.reset);
 return armed?{retry:{run:armed.turn,in:Math.max(0,armed.at-Date.now())}}:{error:'conversationFailed',status:409};
}

// Steer (#1499): the person's words sent into the Conversation's running Turn on the Engine's socket, which the Agent reads
// after its current Step and goes on with, unstopped. Checked as a stop is: the person may write in the Company, the
// Conversation is theirs (the row is read with their session), and the Turn named is the one it has open; the holder
// checks again that it still runs as the words go (lib/engine/turns/steer.mjs). Nothing of it is kept here: the Engine
// keeps the words as the person's own row where they landed.
// `via` (#2136): an Outside assistant's name, which heads the words the Engine is sent as the mark of a message does (#2135),
// so the Agent and the thread read who wrote them; the live line keeps the words alone.
// `files` (#5168): images and files go with the words, copied into the Agent's work folder as a send's are and named in the
// words themselves (prepareAttachments `steer`): the Engine's own `attachments` of a steer take no file of a named Agent's
// (docs/engine-probes/conversation-socket.md 24.1 to 24.3). Nothing of a steer that was not taken stays behind.
// `carry` (#5173): the board beside the chat and what was put into the words, asked and written as a send's are.
export async function steerConversationTurn(db:Database,steer:Steer&{text:string,files?:{name:string,type:string,body:Uint8Array}[],carry?:readonly CarriedRef[],via?:string,key?:string}):Promise<{steered:string}|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:steer.company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await ownRow<{agent_id:string|null}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id'});
 if(!found?.agent_id) return {error:'conversationNotFound',status:404};
 // One asked again under its key (#4235) is answered with the steer it was, though its Turn ended meanwhile.
 if(openTurn(steer.conversation)!==steer.run&&!steeredBefore(steer.conversation,steer.key)) return {error:'steerNotRunning',status:409};
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state==='missing') return {error:'conversationNotFound',status:404};
 if(target.state!=='found') return {error:'conversationEngineNotReached',status:502};
 if(!await joinsWithoutRight(db,target.engine,steer)) return {error:'agentsOlder',status:409};
 const {engine}=target; const {files=[]}=steer;
 const carried=steeredBefore(steer.conversation,steer.key)||!steer.person?{state:'ok' as const,carries:[]}:await carriedFor(db,{company:steer.company,person:steer.person,agent:found.agent_id,conversation:steer.conversation,refs:steer.carry??[]});
 if(carried.state!=='ok') return {error:carried.error,status:carried.status};
 const {carries}=carried;
 const into=(text:string)=>engine.turns.steer({conversation:steer.conversation,turn:steer.run,text:steer.via?`${outsideAssistantMark(steer.via)}\n${text}`:text,words:steer.text,person:steer.person,...(carries.length?{carries}:{}),...(files.length?{files:files.map(file=>file.name)}:{}),...(steer.key?{key:steer.key}:{})});
 const answered=(steered:Awaited<ReturnType<typeof into>>):{steered:string}|Refused=>steered.state==='steered'?{steered:steered.steer}
  :steered.state==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'steerNotRunning',status:409};
 if(!files.length) return answered(await into(withCarried(steer.text,carries)));
 // An image is on the session between its staging and its letting go, so no send of the Conversation goes meanwhile; and one
 // asked again under its key is answered once the first was, with nothing staged a second time.
 return oneSendAtATime(steer.conversation,async()=>{
  if(steeredBefore(steer.conversation,steer.key)) return answered(await into(withCarried(steer.text,carries)));
  const staging=referenceEngine(engine,steer.conversation);
  const ready=await prepareAttachments(staging,{text:withCarried(steer.text,carries),files,links:[],refs:[],steer:true});
  if(ready.state!=='ready') return ready.state==='refused'?{error:'attachFileNotTaken',status:422}:{error:'conversationHermesFailed',status:502};
  const steered=await into(ready.text);
  if(steered.state!=='steered') await letCopiesGo(staging.uncopy,ready.copies);
  return answered(steered);
 });
}

// `unknown`: the request was settled before this call and the holder no longer keeps with what; `choice` is then the Engine's
// limit's own word (not allowed), not a settlement it was seen to make.
export type PermitOutcome={state:'decided',choice:PermissionChoice,at:string,first:boolean,unknown?:true}|{state:'closed',first:false};

// The Agent's hold for one Always allow: the time it lasts until, or the refusal. Another holder is a revoke, or another
// Always allow of the Agent being delivered; the person tries again in a moment.
async function holdAgent(db:Database,steer:Steer):Promise<{until:string}|Refused> {
 const {data,error}=await db.rpc('begin_permission_delivery',{c:steer.company,conversation:steer.conversation});
 if(error) return error.code==='42501'?{error:'conversationNotAllowed',status:403}:{error:'permissionFailed',status:503};
 return typeof data==='string'?{until:data}:{error:'permissionRevokeBusy',status:409};
}

// The Engine's question and Permission request of a Turn on its socket (#1484): read from the socket holder of this
// process, which keeps what the Turn waits on (lib/engine/turns.mjs), never from the browser. The checks: the person may
// write in the Company, the Conversation is theirs (the row is read with their session), and the Turn named
// is the one the Conversation has open; a pick names a choice by its place among those the card draws, and a choice is
// one the request offered and the person's Role may send (permission_choices: "Always allow" for an Administrator or a
// Manager). The holder delivers one answer per request; a second tab's is refused as taken.
type Given={pick:number}|{picks:number[]}|{text:string}|{skip:true}|{box:true};
async function ownTurn(db:Database,{company,conversation,run,person}:Steer):Promise<true|Refused> {
 const {data:writer}=await db.rpc('conversation_can_write',{c:company});
 if(!writer) return {error:'conversationNotAllowed',status:403};
 const {data:found}=await ownRow<{id:string}>(db,{company,conversation,person,columns:'id'});
 if(!found) return {error:'conversationNotFound',status:404};
 return openTurn(conversation)===run?true:{error:'conversationNotRunning',status:409};
}
// An answer to the question the Turn waits on: for a question of one part, a pick, several picks or the person's words;
// for one of several parts (`parts`), one of those or a skip for each part, in its order, at least one answered.
// `box` (#5400): the message box's words with what was attached to them, the answer of each part given as `box`. The Engine takes an
// answer in words alone, so its files are prepared as a steer's are and named in the words (prepareAttachments `steer`), its links and linked
// Conversations head them as a message's do, and one with no words says that the answer is what is attached (`answerAlone`). Nothing
// of an answer that was refused stays behind.
type Box={text:string,files:{name:string,type:string,body:Uint8Array}[],links:string[],chats:string[],carry:readonly CarriedRef[]};
export async function answerConversationTurn(db:Database,steer:Steer&{question:string,answer:Given|{parts:Given[]},box?:Box}):Promise<{state:'answered',answer:string|string[]|(string|string[]|null)[],with?:(AnswerWith|null)[]}|Refused> {
 const own=await ownTurn(db,steer);
 if(own!==true) return own.error==='conversationNotRunning'?{error:'questionClosed',status:409}:own;
 const asked=askedTurn({conversation:steer.conversation,turn:steer.run,request:steer.question});
 // "Not now" on a box for a person's press (#4561, #4563): the Turn goes on without it.
 if(asked?.kind==='box') {
  if('parts' in steer.answer||!('skip' in steer.answer)) return {error:'conversationFailed',status:400};
  const left=await leaveBox({conversation:steer.conversation,turn:steer.run,request:steer.question});
  return left==='answered'?{state:'answered',answer:[]}:left==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'questionClosed',status:409};
 }
 // The same on the box for a sign-in or a one-time code (#5402), which an Outside assistant may pass over; what is typed in it goes to
 // its own route alone (lib/sign-in-box.ts).
 if(asked?.kind==='signIn') {
  if('parts' in steer.answer?steer.answer.parts.length!==1||!('skip' in steer.answer.parts[0]):!('skip' in steer.answer)) return {error:'conversationFailed',status:400};
  const left=await giveSignIn({conversation:steer.conversation,turn:steer.run,request:steer.question,value:''});
  return left.state==='given'?{state:'answered',answer:[]}:left.state==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:left.state==='taken'?'questionTaken':'questionClosed',status:409};
 }
 const card=asked?liveAskingOf(steer.run,asked,[]):null;
 if(!asked||asked.kind!=='question'||card?.kind!=='question') return {error:'questionClosed',status:409};
 const parts=card.parts??[{text:card.text,choices:card.choices,multiple:card.multiple}];
 const given='parts' in steer.answer?steer.answer.parts:[steer.answer];
 const {box}=steer; const boxed=given.map(each=>'box' in each);
 if(given.length!==parts.length||boxed.includes(true)!==!!box) return {error:'conversationFailed',status:400};
 const answers=given.map((each,at):string|string[]|null|undefined=>{
  const part=parts[at];
  if('skip' in each) return parts.length>1?null:undefined;
  if('box' in each) return part.multiple?[box!.text]:box!.text;
  if('text' in each) return part.multiple?[each.text]:each.text;
  if('pick' in each) return part.choices[each.pick];
  if(!part.multiple||new Set(each.picks).size!==each.picks.length) return undefined;
  const picked=each.picks.map(index=>part.choices[index]);
  return picked.some(pick=>pick===undefined)?undefined:picked as string[];
 });
 if(answers.some(answer=>answer===undefined)||answers.every(answer=>answer===null)) return {error:'conversationFailed',status:400};
 const said=answers as (string|string[]|null)[];
 const answered=(delivered:Awaited<ReturnType<typeof answerTurn>>,went?:(AnswerWith|null)[]):Awaited<ReturnType<typeof answerConversationTurn>>=>
  delivered==='answered'?{state:'answered',answer:parts.length>1?said:said[0] as string|string[],...(went?{with:went}:{})}
  :delivered==='taken'?{error:'questionTaken',status:409}:delivered==='unreachable'?{error:'conversationEngineNotReached',status:502}:{error:'questionClosed',status:409};
 const into={conversation:steer.conversation,turn:steer.run,request:steer.question};
 // The person's words answer inside the Turn: one an Administrator's message began on the main Agent keeps no right after them.
 const joins=turnsWriter(steer.conversation)!==steer.person;
 if(!joins&&!box) return answered(await answerTurn({...into,answers:said}));
 const {data:found}=await ownRow<{agent_id:string|null}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id'});
 const target=found?.agent_id?await agentEngine(db,{company:steer.company,agent:found.agent_id}):null;
 if(target?.state!=='found') return {error:'conversationEngineNotReached',status:502};
 if(joins&&!await joinsWithoutRight(db,target.engine,steer)) return {error:'agentsOlder',status:409};
 if(!box) return answered(await answerTurn({...into,answers:said}));
 const person=steer.person; if(!person) return {error:'conversationFailed',status:400};
 const [carried,linked]=await Promise.all([carriedFor(db,{company:steer.company,person,agent:found!.agent_id!,conversation:steer.conversation,refs:box.carry}),
  linkedChatLines(db,{company:steer.company,person,conversation:steer.conversation,chats:box.chats})]);
 if(carried.state!=='ok') return {error:carried.error,status:carried.status};
 if(linked.state!=='ok') return {error:'conversationLinkRefused',status:403};
 const {carries}=carried;
 const names=[...box.files.map(file=>({name:file.name})),...box.chats.map(chat=>({name:'',linked:true as const,chat})),...box.links.map(link=>({name:link,link}))];
 const went:AnswerWith={...(names.length?{files:names.map((file,id)=>({id,...file}))}:{}),...(carries.length?{carries}:{})};
 // An image is on the session between its staging and its letting go, so no send of the Conversation goes meanwhile.
 return oneSendAtATime(steer.conversation,async()=>{
  const staging=referenceEngine(target.engine,steer.conversation);
  const ready=await prepareAttachments(staging,{text:withCarried(box.text.trim()?box.text:answerAlone,carries),files:box.files,links:box.links,refs:linked.lines,steer:true});
  if(ready.state!=='ready') return ready.state==='refused'?{error:'attachFileNotTaken',status:422}:{error:'conversationHermesFailed',status:502};
  const withs=boxed.map(each=>each?went:null);
  const delivered=await answerTurn({...into,answers:said.map((each,at)=>boxed[at]?Array.isArray(each)?[ready.text]:ready.text:each),shown:{answers:said,with:withs}});
  // One whose delivery got no answer may have reached the Agent, which then opens its copies.
  if(delivered==='gone'||delivered==='taken') await letCopiesGo(staging.uncopy,ready.copies);
  return answered(delivered,withs);
 });
}

// A choice on the Permission request the Turn waits on. "For the rest of this Conversation" is the Engine's own `session`
// choice: its session is the Conversation's, so the same rule is not asked again in it, and is in another. "Always allow"
// is kept by the Engine on the Agent's own profile, under the Agent's hold, and who allowed it is the
// person's record, named by the rule keys the request carried (tools/approval.py _persist_choice saves those). A request
// the Engine no longer waits on answers the choice it settled with, or not allowed.
// How long an Always allow whose reply was lost waits for the holder to settle it (#1693): a settlement arrives live, or
// with the events the holder missed when its socket came back, moments after the drop, and the delivery hold lasts 60s.
const lateAllowWait=5000;
// The holder's settlement of the request, when it comes within `wait` ms: null when it has not, or does not (#1693).
async function settledWithin(conversation:string,request:string,wait:number) {
 const stop=new AbortController();
 const timer=setTimeout(()=>stop.abort(),wait); timer.unref?.();
 try {
  for await(const event of followTurns(conversation,0,stop.signal)) {
   if(event.kind==='settled'&&event.settled.id===request) return event.settled;
  }
  return null;
 } finally { clearTimeout(timer); }
}
// The keys among the request's that the Engine's own profile lists, read until two reads agree they are there, for a
// short while: a late settlement is recorded as what the Engine kept, so a key it never kept is not written back by a
// later revoke (CodeRabbit on #1693). Nothing when the profile cannot be read; the hold then runs out with no record.
const keptWait=250, keptFor=2000;
async function keptKeys(db:Database,steer:Steer,keys:string[]):Promise<string[]> {
 const {data:found}=await ownRow<{agent_id:string|null}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id'});
 if(!found?.agent_id) return [];
 const target=await agentEngine(db,{company:steer.company,agent:found.agent_id});
 if(target.state!=='found') return [];
 let seen:string[]|null=null;
 for(const until=Date.now()+keptFor;Date.now()<until;) {
  const read=await target.engine.config.standingPermissions();
  if(read.state!=='found') return [];
  const kept=keys.filter(key=>read.entries.includes(key));
  if(kept.length&&seen?.length===kept.length&&kept.every((key,at)=>key===seen?.[at])) return kept;
  if(kept.length) seen=kept;
  await new Promise(resolve=>setTimeout(resolve,keptWait));
 }
 return seen??[];
}
// The person's record of what they allowed always (#3786): written once the Engine took the choice, so a failed write
// leaves the Engine's entry with no person named. It is tried again, a few times apart (one call is one insert, so a
// failed one wrote nothing; one whose reply alone was lost may be written twice, which agent_permission_grants reads as
// one, by its distinct entries); one that still fails is logged by name: the Company, the Agent, the entries, never a key.
// The person is still told it was decided, because the Engine took it.
const recordTries=3, recordApartMs=200;
async function recordAllowedBy(db:Database,steer:Steer,entries:string[]) {
 if(!entries.length) return;
 let code:string|null=null;
 for(let tried=0;tried<recordTries;tried++) {
  if(tried) await new Promise(resolve=>setTimeout(resolve,recordApartMs*tried));
  const {error}=await Promise.resolve(db.rpc('record_permission_allowed',{c:steer.company,conversation:steer.conversation,entries})).catch(()=>({error:{code:'unreachable'}}));
  if(!error) return;
  code=error.code||null;
 }
 const agent=await ownRow<{agent_id:string|null}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id'}).then(({data})=>data?.agent_id??null,()=>null);
 console.error(JSON.stringify({event:'permission_allowed_not_recorded',company:steer.company,agent,conversation:steer.conversation,entries,code}));
}
// A build an Agent asked for (#5027, ADR 0089) is allowed once, by an Administrator by their Role now, and in gtmworks itself: an
// Outside assistant (`assistant`) may only refuse it, its Administrator's included. Who pressed is kept in the Activity log.
async function recordBuildPress(db:Database,steer:Steer&{choice:PermissionChoice},asked:{description:string,command:string}) {
 const {data}=await ownRow<{agent_id:string|null,person_id:string}>(db,{company:steer.company,conversation:steer.conversation,person:steer.person,columns:'agent_id,person_id'});
 if(data?.agent_id&&steer.person) await logBuildPress({company:steer.company,agent:data.agent_id,person:steer.person,allowed:steer.choice==='once',asked,teller:data.person_id});
}
export async function permitConversationTurn(db:Database,steer:Steer&{permission:string,choice:PermissionChoice,assistant?:true}):Promise<PermitOutcome|Refused> {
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
  if(settled?.kind==='settled'&&'choice' in settled.settled) return {state:'decided',choice:settled.settled.choice,at,first:false};
  return {state:'decided',choice:'deny',at,first:false,unknown:true};
 };
 const asked=askedTurn({conversation:steer.conversation,turn:steer.run,request:steer.permission});
 if(!asked) return lapsed();
 if(asked.kind!=='permission'||!asked.choices.includes(steer.choice)) return {error:'conversationFailed',status:400};
 const build=isBuild(asked);
 if(build&&steer.choice!=='deny') {
  const {data:administrator}=steer.assistant?{data:false}:await db.rpc('is_company_owner',{c:steer.company});
  if(!choicesFor(asked,[steer.choice],administrator===true).length) return {error:'buildNotAllowed',status:403};
 }
 const held=steer.choice==='always'?await holdAgent(db,steer):null;
 if(held&&'error' in held) return held;
 const allows=asked.keys.filter(key=>!key.includes('\u0000')&&key.toWellFormed()===key);
 const recordAllowed=(entries:string[])=>recordAllowedBy(db,steer,entries);
 let mayStillLand=false;
 try {
  const delivered=await chooseTurn({conversation:steer.conversation,turn:steer.run,request:steer.permission,choice:steer.choice});
  if(delivered==='answered') {
   if(steer.choice==='always') await recordAllowed(allows);
   if(build) await recordBuildPress(db,steer,asked);
   return {state:'decided',choice:steer.choice,at,first:true};
  }
  if(delivered==='taken') return {error:'permissionFailed',status:409};
  if(delivered!=='unreachable') return lapsed();
  mayStillLand=true;
  // The reply was lost, but the Engine may have taken the choice and written its keys while the person's record waited
  // (#1693). The holder settles the request when the Engine's own word arrives (its request.cancel, resolved, live or
  // with the missed events): an Always allow settled that way is recorded as what the Engine's own profile lists, and its
  // hold ends. One settled otherwise, not kept by the Engine, or not within the bound records nothing and its hold runs
  // out as before.
  if(held&&steer.choice==='always') {
   const settled=await settledWithin(steer.conversation,steer.permission,lateAllowWait);
   if(settled?.kind==='permission'&&'choice' in settled&&settled.choice==='always') {
    const kept=await keptKeys(db,steer,allows);
    if(kept.length) {
     await recordAllowed(kept);
     mayStillLand=false;
    }
   }
  }
  if(build) {
   const settled=await settledWithin(steer.conversation,steer.permission,lateAllowWait);
   if(settled?.kind==='permission'&&'choice' in settled&&settled.choice===steer.choice) await recordBuildPress(db,steer,asked);
   else if(!settled) buildPressUnread({company:steer.company,agent:null,allowed:steer.choice==='once'});
  }
  return {error:'conversationEngineNotReached',status:502};
 } finally {
  if(held&&!mayStillLand) await db.rpc('end_permission_delivery',{c:steer.company,conversation:steer.conversation,held:held.until}).then(()=>{},()=>{});
 }
}
