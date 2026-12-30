import 'server-only';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { agentEngine, askedTurn, followTurns, heldSession, openTurn, turnEvents } from './engine/handle.mjs';
import { assistantJoins } from './agent-turn.mjs';
import { appByKey } from './app-catalogue.mjs';
import { onlyWaits } from './holding-wait.mjs';
import { buildLink, isBuild } from './asked-build.mjs';
import { viewFolder } from './live-steps.mjs';
import { turnLines, type LiveAsking } from './conversation-live.mjs';
import { conversationMessagesPage, readConversationFile } from './conversation-messages';
import { answerConversationTurn, permitConversationTurn, steerConversationTurn, stopConversationTurn } from './conversation-steer';
import { replyOfTurn } from './outside-assistant-reply.mjs';
import { imageMarkerWords } from './attachments.mjs';
import { readableCites } from './cites.mjs';
import { messageTooLong } from './message-length.mjs';
import { assistantMarkName, assistantMarkWords, outsideAssistantName } from './outside-assistant.mjs';
import { agentNotPicked, assistantUnread, conversationNotFound, engineNotReached, failure, mayWrite, ownConversation, pickedAgent, text, tooLong, viewerReason, type Owned, type PersonDb } from './outside-assistant-gate';
import type { ConversationMessage, MessageFile } from './conversations';
import type { PermissionChoice } from './engine.mjs';

// The acts of an Outside assistant on a running Turn (ADR 0051 item 6.2, #2136): wait for the Agent's reply, steer or stop the
// Turn, answer a question the Agent asks or a Permission request, and get a file the Agent sent. Each is a thin adapter over
// the module the browser's own route calls (lib/conversation-steer.ts, lib/conversation-live.mjs,
// lib/conversation-messages.ts), so a Role, a Viewer, another person's Conversation and an Agent not picked all refuse as they
// do there; the Turn, its questions and its Permission requests are the Engine's, held by this process's socket holder
// (ADR 0046), and none of it is kept here. Each act that goes through writes one Activity log row naming the person, the
// Agent and the assistant, never the words (supabase/migrations/…_outside_assistant_turn_acts.sql). A steer's words carry the
// assistant's mark as a message's do (#2135); a question's answer and a Permission choice are the Engine's own values (a
// pick must read as the choice's words, a choice is one of four), so they carry the assistant in the Activity log alone.

type Caller={db:PersonDb,person:string,token:string,clientId:string};
type Refused={error:string,status:number};

// The longest one wait holds a request: under the 60 seconds most MCP clients allow a request, whatever the client's own
// limit asks.
const defaultWait=25, longestWait=45;
// The most words of the reply so far a "still working" answer carries.
const partialLimit=2000;
const permissionWords:readonly [PermissionChoice,...PermissionChoice[]]=['once','session','always','deny'];
const fileUri=(conversation:string,key:string)=>`gtmworks://conversation/${conversation}/file/${key}`;
// A message the Agent sent with the files it handed over, as the assistant can fetch them: each Engine file by its key
// (`get_file`, or the resource of its address), and none by a link that needs the browser's cookie.
const filesOf=(conversation:string,files:MessageFile[]|undefined)=>(files??[]).flatMap(file=>file.key?[{key:file.key,name:file.name,...(file.image?{image:true}:{}),...(file.state?{state:file.state}:{}),uri:fileUri(conversation,file.key)}]:[]);
/** A page's messages with the address of each file the Agent handed over, for `read_messages`. */
export const withFileAddresses=(conversation:string)=>(message:ConversationMessage)=>message.files?{...message,files:message.files.map(file=>file.key?{...file,uri:fileUri(conversation,file.key)}:file)}:message;
/** A message as an Outside assistant reads it: a person's cites (#5034) as quotes over their words, never the form they travel in. */
export const asRead=<Message extends Pick<ConversationMessage,'author'|'body'>>(message:Message):Message=>message.author==='person'?{...message,body:readableCites(message.body)}:message;

/** The Turn the Conversation has open on this process's socket holder, resumed first when the process did not see it begin
 * (#1486), as the browser's live read does. */
async function openRun(db:PersonDb,found:Owned):Promise<string|undefined> {
 const known=openTurn(found.id);
 if(known||!found.agent_id||!found.hermes_session_id) return known;
 const target=await agentEngine(db,{company:found.company_id,agent:found.agent_id,presence:true});
 if(target.state==='found') await target.engine.turns.recover({conversation:found.id,session:found.hermes_session_id,of:{company:found.company_id,agent:found.agent_id}}).catch(()=>false);
 return openTurn(found.id);
}

/** The Agent's reply once its Turn is over: the words and the files after the person's message, read from the Engine's session
 * as the browser's page reads them. With `of` (the Turn that ended: its Run and the row of the message it took), the reply of
 * that Turn alone, found by the person's message it answered; `unbound` when that message is not in the page, so no reply can
 * be told to be that Turn's. Without it, the newest reply. Null when the Conversation cannot be read now. */
async function latestReply(db:PersonDb,found:Owned,of?:{run:string,row?:number,uid?:string}):Promise<{reply:{body:string,files:ReturnType<typeof filesOf>}|null,stopped:boolean,cut:boolean,unbound?:true,awaiting?:true,silent?:true}|null> {
 const read=await conversationMessagesPage(db,found.company_id,found,{offset:0,limit:20}).catch(()=>null);
 if(!read) return null;
 const none={reply:null,stopped:false,cut:false};
 if(read.state==='none') return none;
 if(read.state!=='found') return null;
 const {turn,stopped,cut,unbound,awaiting,silent}=replyOfTurn(read.messages,of);
 if(unbound) return {...none,unbound:true};
 if(!turn.length) return {...none,...(silent?{silent}:{})};
 const body=[...turn].reverse().find(message=>message.body.trim())?.body??'';
 const files=turn.flatMap(message=>filesOf(found.id,message.files));
 return {reply:{body,files},stopped,cut,...(awaiting?{awaiting}:{})};
}

// What the Agent's sign that it had nothing to say means to the assistant (#4679).
const silentNote='The Agent finished with nothing to add in words; it may have reacted to the message instead.';

// The request a Turn waits on its person for, as the assistant answers it: a question's parts with their choices in the
// order a pick names them, or a Permission request's command and the choices this person's Role may send.
function pendingOf(asking:LiveAsking) {
 if(asking.kind==='question') {
  const parts=asking.parts??[{text:asking.text,choices:asking.choices,multiple:asking.multiple}];
  return {state:'question' as const,run:asking.run,question:{id:asking.id,parts:parts.map(part=>({text:part.text,choices:part.choices,multiple:part.multiple}))},
   next:'Call answer_question with this question id and one answer per part: a pick (the number of a choice, counting from 0), picks (several choices of a part that takes several), text (your own words) or skip.'};
 }
 // A box that connects an App (#4561) or installs a Skill (#4563) or a plugin (#4564) is pressed by an Administrator in gtmworks; an assistant may
 // only go on without it.
 if(asking.kind==='box') {
  const text=asking.plugins.length?`Install the plugin ${asking.plugins.map(plugin=>plugin.name).join(', ')}?`:asking.skills.length?`Install the skill ${asking.skills.map(skill=>skill.name).join(', ')}?`:`Connect ${asking.apps.map(app=>appByKey(app)?.name??app).join(', ')}?`;
  return {state:'question' as const,run:asking.run,question:{id:asking.id,parts:[{text,choices:[],multiple:false}]},
   next:'Ask the person to press the box in this Conversation in gtmworks, where an Administrator approves it. To go on without it, call answer_question with this question id and one part: skip.'};
 }
 // A sign-in or a one-time code (#5402) is typed by a person in gtmworks, never given by an assistant, which may only go on without it.
 if(asking.kind==='signIn') return {state:'question' as const,run:asking.run,question:{id:asking.id,parts:[{text:`${asking.want==='code'?'Give the one-time code':'Give the sign-in'} for ${asking.site}?`,choices:[],multiple:false}]},
  next:`Ask the person to type it in the box in this Conversation in gtmworks${asking.want==='code'?'':', where an Administrator can save it'}. Never ask them for a password or a code yourself. To go on without it, call answer_question with this question id and one part: skip.`};
 // A build an Agent asks for (#5027) is allowed by an Administrator in gtmworks alone: the assistant is told of it, and may only refuse it.
 if(isBuild(asking)) return {state:'permission' as const,run:asking.run,
  permission:{id:asking.id,...(asking.build?{description:`The Agent asks to start or change the build of ${asking.build.repository}#${asking.build.number}.`,issue:{title:asking.build.title,link:buildLink(asking.build)}}:{description:'The Agent asks to start or change a build.'}),choices:asking.choices},
  next:'Ask the person to open this Conversation in gtmworks, where an Administrator presses "Allow once" on it. It cannot be allowed from here. To refuse it, call answer_permission with this permission id and deny.'};
 return {state:'permission' as const,run:asking.run,permission:{id:asking.id,description:asking.description,command:asking.command,choices:asking.choices},
  next:`${asking.cut?'Part of this call is not shown in the command: tell the person so before they choose. ':''}Call answer_permission with this permission id and one of its choices: once, session (for the rest of this Conversation), always, or deny.`};
}

/** Wait for the Turn the Conversation has open, as the browser's live read follows it, until it answers one of: the reply,
 * the question or Permission request it waits on, or still working when `seconds` pass. One deadline bounds the whole call:
 * the check that the Conversation is the person's, the Turn's recovery, the follow and the reads of the reply. */
async function wait(caller:Caller,conversation:string,seconds:number) {
 const {db,person}=caller;
 const stop=new AbortController();
 const timer=setTimeout(()=>stop.abort(),seconds*1000); timer.unref?.();
 const late=Symbol('late');
 let found!:Owned; let known=false;
 // Work that may outlast the deadline: its answer, or `late` once the deadline passes first.
 const within=<T,>(work:Promise<T>):Promise<T|typeof late>=>stop.signal.aborted?Promise.resolve(late):Promise.race([work,new Promise<typeof late>(resolve=>stop.signal.addEventListener('abort',()=>resolve(late),{once:true}))]);
 let steps=0; let now:string|null=null; let said='';
 // A Turn that handed work to a background sub-agent (#3400): the Turn whose reply is awaited (undefined: the newest reply),
 // null while nothing is awaited. Set in the follow below.
 let awaited:{run:string,row?:number,uid?:string}|undefined|null=null;
 // The Agent is working: what the call knows of the Turn when its time is up.
 const working=()=>{
  // While a sub-agent's answer is awaited, only a Turn the Engine began itself is named: a Turn of another message of the
  // person's is other work, never offered to steer_turn or stop_turn as this one's.
  const open=known?openTurn(found.id):undefined;
  const named=open&&(awaited===null||begunBySelf(found.id,open))?open:undefined;
  // That other Turn is followed by the next wait, which names it; no act is offered on it from here, unbound to a run.
  if(open&&!named) return {state:'working' as const,stepsDone:steps,
   next:'The Agent is answering another message of this person\'s before the sub-agent\'s result. Call wait_for_reply again to follow that Turn.'};
  return {state:'working' as const,...(named?{run:named}:{}),stepsDone:steps,...(now?{now}:{}),...(said?{said:said.length>partialLimit?`…${said.slice(-partialLimit)}`:said}:{}),
   next:'The Agent is still working. Call wait_for_reply again to go on waiting, steer_turn to correct it, or stop_turn to stop it.'};
 };
 try {
  // Nothing is told of a Conversation before it is known to be the person's, so a check that outlasts the deadline answers none.
  const owned=await within(ownConversation(db,person,conversation));
  if(owned===late) return {error:'The Conversation could not be checked in time. Try again.'};
  if(!owned) return {error:conversationNotFound};
  found=owned; known=true;
  const prepared=await within(Promise.all([openRun(db,found),db.rpc('permission_choices',{c:found.company_id})]));
  if(prepared===late) return working();
  let run=prepared[0]; const may=prepared[1].data as PermissionChoice[]|null;
  // A Turn that handed work to a background sub-agent (#3400) ends at its interim line: the Engine answers the sub-agent's
  // result in a Turn it begins itself, and that answer is the reply. Until it is written the wait goes on, following that Turn;
  // `awaited` is then the Turn whose reply it is (undefined: the newest reply), null while nothing is awaited.
  for(;;) {
   let next:number|null=null;
   // The Turn named is the one followed: another Turn queued behind it (a steer carried on, then refused) is not its reply.
   const fold=viewFolder();
   for await(const rawLine of turnLines(found.id,stop.signal,may??[],{mine:run??null})) {
    const line=fold(rawLine); if(!line) continue;
    if('asking' in line) {
     // Replayed from the Turn's start: one the Engine no longer waits on is told as settled next, so only an open one answers.
     if(askedTurn({conversation:found.id,turn:line.asking.run,request:line.asking.id})) return pendingOf(line.asking);
     continue;
    }
    if('delta' in line) { said+=line.delta; continue; }
    if('steps' in line) { steps=line.steps.length; now=line.now?(line.now.label||line.now.tool):null; continue; }
    if(!('end' in line)) continue;
    if(line.end==='none'||line.end==='ended') {
     // The reply of the Turn that ended alone; the newest reply only when no Turn was followed, or the Turn followed is one the
     // Engine began itself, which took no message of the person's (its answer to a sub-agent's result, a Card's notice).
     const row='row' in line?line.row:undefined; const uid='uid' in line?line.uid:undefined;
     const ran=line.end==='ended'&&'run' in line&&line.run?line.run:null;
     const self=!!ran&&begunBySelf(found.id,ran);
     const of:{run:string,row?:number,uid?:string}|undefined=awaited!==null?awaited:ran&&!self?{run:ran,...(row!==undefined?{row}:{}),...(uid?{uid}:{})}:undefined;
     // Where the holder's events stand at this end (the followed Turn's own end): a Turn begun after it answers what is awaited.
     const events=turnEvents(found.id,0);
     const mark=(ran?events.findLast(event=>event.kind==='end'&&event.turn===ran)?.n:undefined)??events.at(-1)?.n??0;
     const read=await within(latestReply(db,found,of));
     if(read===late) return working();
     if(!read) return {error:'The Conversation could not be read. Try again.'};
     const outcome=line.end==='ended'&&'outcome' in line&&line.outcome?line.outcome:'done';
     if(read.awaiting&&outcome==='done') { awaited=of; next=mark; break; }
     if(line.end==='ended') {
      // A Turn that did not finish and left no stopped or cut reply of its own has none.
      const own=outcome==='done'||read.stopped||read.cut;
      const retry='retry' in line&&line.retry?line.retry:null;
      // The run and the outcome tell one Turn: the awaited one when its answer came, the Engine's own Turn when that did not finish.
      return {state:'ended' as const,run:outcome==='done'?awaited?.run??line.run:line.run,outcome,...(read.reply&&own?{reply:read.reply}:{}),...(read.unbound?{note:'The reply could not be matched to this Turn: call read_messages for it.'}:read.silent?{note:silentNote}:{}),
       ...('cause' in line&&line.cause?{cause:line.cause}:{}),...(retry?{retry}:{}),
       ...(retry?{next:'The Agent has its own retry scheduled: call wait_for_reply to follow it. Do not send the message again.'}:outcome==='done'?{}:{next:'The Turn did not finish. Call send_message to ask again.'})};
     }
     if(read.silent) return {state:'ended' as const,outcome:'done' as const,note:silentNote};
     return read.reply?{state:'ended' as const,outcome:read.stopped?'stopped':read.cut?'interrupted':'done',reply:read.reply}:{state:'idle' as const,next:'No Turn is running and the Agent has not answered. Call send_message to give it work.'};
    }
    // The Engine could not be followed: told, not waited on. A stream closed with no end is held to the limit, so a client told to
    // call again does not loop.
    if(line.end==='unreachable'||line.end==='gone') return {error:engineNotReached};
    if(!stop.signal.aborted) await new Promise(resolve=>stop.signal.addEventListener('abort',resolve,{once:true}));
    break;
   }
   if(next===null) break;
   // The Turn that answers what is awaited: one the Engine begins itself, since or open now; still working when none begins in
   // time. A Turn of a message of the person's is other work: its reply, question or Permission request is never told as the
   // awaited answer, so the call ends working and the next one follows that Turn as its own.
   const begun=await within(turnAfter(found.id,next,stop.signal));
   if(begun===late||!begun||!begunBySelf(found.id,begun)) return working();
   run=begun;
  }
  // Past the limit with the Turn still open: the Agent is working. A Turn that began and ended while the stream was read
  // again is answered by its own end, not by the Conversation's newest reply, which may be an earlier Turn's.
  if(!openTurn(found.id)&&run) {
   const end=turnEvents(found.id,0).findLast(event=>event.kind==='end'&&event.turn===run);
   const outcome=end?.kind==='end'?end.outcome:'done';
   // Past an awaited answer the Turn followed is the Engine's own, which took no message: the reply is the awaited Turn's.
   const read=await within(latestReply(db,found,awaited!==null?awaited:{run,...(end?.kind==='end'&&end.row!==undefined?{row:end.row,...(end.uid?{uid:end.uid}:{})}:{})}));
   if(read&&read!==late&&read.reply&&!read.awaiting&&(outcome==='done'||read.stopped||read.cut)) return {state:'ended' as const,run:awaited?.run??run,outcome,reply:read.reply};
   if(end&&outcome!=='done') return {state:'ended' as const,run,outcome,next:'The Turn did not finish. Call send_message to ask again.'};
  }
  return working();
 } finally { clearTimeout(timer); }
}

/** Whether the Engine began `run` itself, taking no message of the person's (#3400). */
function begunBySelf(conversation:string,run:string) {
 return turnEvents(conversation,0).some(event=>event.kind==='turn'&&event.turn===run&&event.self);
}

/** The first Turn the holder began after its `since`-th event, or the one open now; null when `signal` ends first. */
async function turnAfter(conversation:string,since:number,signal:AbortSignal):Promise<string|null> {
 const open=openTurn(conversation);
 if(open) return open;
 for await(const event of followTurns(conversation,since,signal)) if(event.kind==='turn') return event.turn;
 return null;
}

/** The words a refusal of the browser's modules is told in. */
function steerRefusal(done:Refused,context:'steer'|'stop'|'answer'|'permission') {
 switch(done.error) {
  case 'conversationNotAllowed': return failure(context==='permission'?'This person\'s Role may not choose that. Choose once, session or deny.':viewerReason);
  case 'buildNotAllowed': return failure('A build is allowed only by an Administrator, in this Conversation in gtmworks, once. Ask the person to open it there; from here it can only be refused, with deny.');
  case 'conversationNotFound': return failure(conversationNotFound);
  case 'conversationEngineNotReached': return failure(engineNotReached);
  case 'steerNotRunning': return failure('The Agent is not running a Turn now: it may have just finished. Call wait_for_reply to read its reply.');
  case 'questionClosed': return failure('That question is no longer waiting for an answer: the Turn moved on or ended. Call wait_for_reply to see where it is.');
  case 'questionTaken': return failure('That question is being answered somewhere else. Call wait_for_reply to see where it is.');
  case 'permissionClosed': return failure('That request is no longer waiting: the Turn moved on or ended. Call wait_for_reply to see where it is.');
  case 'permissionRevokeBusy': return failure('Another “always allow” of this Agent is being saved. Try again in a moment.');
  case 'permissionFailed': return failure('The choice could not be sent. Try again.');
  case 'conversationFailed': return failure(context==='answer'?'That answer does not fit the question: give one answer per part, a pick that is one of its choices, and words that are not empty.':'The request could not be understood.');
  default: return failure('The agent engine could not take that. Try again.');
 }
}

/** The Activity log row of an act through the assistant: the person, the Agent and the assistant, never the words. A write that
 * fails is tried again, never the act itself, which has gone and is not undone; when it still fails the answer says so, as
 * `logged:false`, so the assistant does not report an act the log lacks as fully recorded. */
async function logAct(caller:Caller,found:Owned,act:'conversation_steer'|'conversation_stop'|'conversation_answer'|'conversation_permission',choice?:PermissionChoice):Promise<{logged?:false,logNote?:string}> {
 let reason='unknown error';
 for(let attempt=0;attempt<3;attempt++) {
  if(attempt) await new Promise(resolve=>setTimeout(resolve,200*attempt));
  const {error}=await caller.db.rpc('log_outside_assistant_act',{c:found.company_id,conversation:found.id,act,choice:choice??null}).then(done=>done,failed=>({error:{message:String(failed?.message||failed)}}));
  if(!error) return {};
  reason=error.message||reason;
 }
 console.error(`MCP: the assistant's act was not logged: ${reason}`);
 return {logged:false,logNote:'The act went through, but its Activity log row could not be written. Do not repeat the act.'};
}

/** A Conversation of the person's that they may write in, with its Agent still picked for them; the refusal when not. */
async function writable(caller:Caller,conversation:string):Promise<{found:Owned}|{refusal:ReturnType<typeof failure>}> {
 const found=await ownConversation(caller.db,caller.person,conversation);
 if(!found) return {refusal:failure(conversationNotFound)};
 if(!await mayWrite(caller.db,found.company_id)) return {refusal:failure(viewerReason)};
 if(!await pickedAgent(caller.db,found.company_id,found.agent_id)) return {refusal:failure(agentNotPicked)};
 return {found};
}

/** The assistant's words go into the Turn that runs: from then on it closes no question that waits on the person (#5561, ADR 0107). */
function assistantSpoke(conversation:string) {
 const held=heldSession(conversation);
 if(held&&'session' in held) assistantJoins(held.session);
}

/** The Turn an act names: the one the assistant read, or the Conversation's open one; the refusal when none runs. */
async function turnOf(caller:Caller,found:Owned,named:string|undefined) {
 const run=await openRun(caller.db,found);
 if(!run||named&&named!==run) return null;
 return run;
}

const given=z.object({
 pick:z.number().int().min(0).max(3).optional().describe('One choice of the part, by its number counting from 0.'),
 picks:z.array(z.number().int().min(0).max(3)).min(1).max(4).optional().describe('Several choices of a part that takes several, by their numbers.'),
 text:z.string().optional().describe('Your own words, when you pick none of the choices.'),
 skip:z.boolean().optional().describe('Skip this part: only on a question of several parts.'),
});

export function registerTurnTools(server:McpServer,caller:Caller) {
 const {db,person,token,clientId}=caller;
 server.registerTool('wait_for_reply',{
  description:'Wait for the Agent\'s reply in one of this person\'s Conversations, up to a limit. Answers one of: the reply (state "ended", with its words and the files it sent), a question or Permission request the Agent waits on this person for (state "question" or "permission", with what to call next), or "working" when the limit passes with the Turn still running, with what to call next. It does not poll: call it once and read its state.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   seconds:z.number().int().min(1).max(longestWait).optional().describe(`How long to wait, at most ${longestWait} seconds; ${defaultWait} when absent.`),
  },
 },async({conversation,seconds})=>{
  const done=await onlyWaits(wait(caller,conversation,Math.min(seconds??defaultWait,longestWait)));
  return 'state' in done?text(done):failure(done.error);
 });
 server.registerTool('steer_turn',{
  description:'Send words into the Agent\'s running Turn to correct it mid-way: the Agent reads them after its current Step and goes on, unstopped. They carry the assistant\'s mark. Refused when no Turn runs.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   message:z.string().min(1).describe('The words for the Agent.'),
   run:z.string().optional().describe('The Turn wait_for_reply or send_message answered, when you mean one Turn only; the open one when absent.'),
  },
 },async({conversation,message,run})=>{
  const own=await writable(caller,conversation);
  if('refusal' in own) return own.refusal;
  const words=message.trim();
  if(!words) return failure('The message is empty.');
  if(messageTooLong(words)) return failure(tooLong);
  if(imageMarkerWords(words)) return failure('The message ends with a line that reads as an attached image. Remove that line and send again.');
  if(assistantMarkWords(words)) return failure('The message starts with an Outside assistant\'s mark, which only the door writes. Change that line and send again.');
  const via=await outsideAssistantName(token,clientId);
  if(!via) return failure(assistantUnread);
  const open=await turnOf(caller,own.found,run);
  if(!open) return failure('The Agent is not running a Turn now: it may have just finished. Call wait_for_reply to read its reply.');
  assistantSpoke(conversation);
  const done=await steerConversationTurn(db,{company:own.found.company_id,conversation,run:open,text:words,via:assistantMarkName(via),person});
  if('error' in done) return steerRefusal(done,'steer');
  const logged=await logAct(caller,own.found,'conversation_steer');
  return text({steered:true,run:open,...logged,next:'Call wait_for_reply to follow the Turn.'});
 });
 server.registerTool('stop_turn',{
  description:'Stop the Agent\'s running Turn in one of this person\'s Conversations. Answers whether a Turn was stopped; nothing running is not an error.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   run:z.string().optional().describe('The Turn wait_for_reply or send_message answered, when you mean one Turn only; the open one when absent.'),
  },
 },async({conversation,run})=>{
  const own=await writable(caller,conversation);
  if('refusal' in own) return own.refusal;
  const open=await turnOf(caller,own.found,run);
  if(!open) return text({stopped:false,note:'The Agent is not running a Turn now.'});
  const done=await stopConversationTurn(db,{company:own.found.company_id,conversation,run:open,person});
  if('error' in done) return steerRefusal(done,'stop');
  const logged=done.stopped?await logAct(caller,own.found,'conversation_stop'):{};
  return text({stopped:done.stopped,run:open,...logged});
 });
 server.registerTool('answer_question',{
  description:'Answer a question the Agent asks in its running Turn (state "question" in wait_for_reply). A question that waits in the person\'s Inbox is another thing: only the person answers it, in gtmworks. Give one answer per part of the question, in its order: a pick (the number of a choice, from 0), picks (several choices, where the part takes several), your own text, or skip on a question of several parts. The Agent\'s Turn goes on with the answer.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   question:z.string().min(1).describe('The question id wait_for_reply answered.'),
   answers:z.array(given).min(1).max(5).describe('One answer per part of the question, in its order.'),
  },
 },async({conversation,question,answers})=>{
  const own=await writable(caller,conversation);
  if('refusal' in own) return own.refusal;
  const open=await openRun(db,own.found);
  if(!open) return failure('That question is no longer waiting for an answer: the Turn moved on or ended. Call wait_for_reply to see where it is.');
  // One answer of one kind each, as the browser's card sends it.
  const parts=answers.map(each=>{
   const kinds=[each.pick!==undefined,each.picks!==undefined,each.text!==undefined,each.skip===true].filter(Boolean).length;
   if(kinds!==1) return null;
   if(each.text!==undefined) return each.text.trim()?{text:each.text}:null;
   if(each.pick!==undefined) return {pick:each.pick};
   if(each.picks) return {picks:each.picks};
   return {skip:true as const};
  });
  if(parts.some(part=>!part)) return failure('Give each part exactly one of pick, picks, text or skip, and text that is not empty.');
  if(answers.some(each=>each.text!==undefined&&messageTooLong(each.text))) return failure(tooLong);
  const steer={company:own.found.company_id,conversation,run:open,question,person};
  assistantSpoke(conversation);
  const done=await answerConversationTurn(db,{...steer,answer:parts.length>1?{parts:parts as NonNullable<(typeof parts)[number]>[]}:parts[0]!});
  if('error' in done) return steerRefusal(done,'answer');
  const logged=await logAct(caller,own.found,'conversation_answer');
  return text({answered:true,...logged,next:'Call wait_for_reply to follow the Turn.'});
 });
 server.registerTool('answer_permission',{
  description:'Answer a Permission request the Agent waits on this person for (state "permission" in wait_for_reply): once, session (for the rest of this Conversation), always, or deny. Only the choices the request offered and this person\'s Role may send are taken; always needs an Administrator or a Manager. A request to start a build is allowed only in gtmworks, by an Administrator: from here it takes deny alone. The Agent\'s Turn goes on with the choice.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   permission:z.string().min(1).describe('The permission id wait_for_reply answered.'),
   choice:z.enum(permissionWords).describe('once, session, always or deny.'),
  },
 },async({conversation,permission,choice})=>{
  const own=await writable(caller,conversation);
  if('refusal' in own) return own.refusal;
  const open=await openRun(db,own.found);
  if(!open) return failure('That request is no longer waiting: the Turn moved on or ended. Call wait_for_reply to see where it is.');
  const done=await permitConversationTurn(db,{company:own.found.company_id,conversation,run:open,permission,choice,person,assistant:true});
  if('error' in done) return steerRefusal(done,'permission');
  if(done.state==='closed') return text({decided:null,note:'The request was closed with the Turn: nothing was allowed.'});
  // Settled before this call with what the holder no longer keeps: not told as a denial, which it may not have been.
  if(done.unknown) return text({decided:null,first:false,note:'The request was settled before this call, and what it was settled with is no longer known: it may have been allowed. Call wait_for_reply to see where the Turn is.'});
  // Only the choice that went to the Engine is the person's act; a request already settled tells what it settled with.
  const logged=done.first?await logAct(caller,own.found,'conversation_permission',choice):{};
  return text({decided:done.choice,first:done.first,...logged,next:'Call wait_for_reply to follow the Turn.'});
 });
 // A file the Agent sent, fetched with the token and never with the browser's cookie: its bytes are read from the Engine each
 // time and kept nowhere (lib/conversation-messages/files.ts), and come back as embedded content the client can read.
 const fetchFile=async(conversation:string,file:string):Promise<{name:string,type:string,body:Uint8Array,uri:string}|{error:string}>=>{
  const found=await ownConversation(db,person,conversation);
  if(!found) return {error:conversationNotFound};
  const read=await readConversationFile(db,{company:found.company_id,person,conversation,file}).catch(()=>null);
  if(read?.state==='found') return {name:read.name,type:read.type,body:read.body,uri:fileUri(conversation,file)};
  if(read?.state==='missing') return {error:'That file was not found in this Conversation.'};
  if(read?.state==='tooLarge') return {error:'That file is too large to send through the assistant.'};
  return {error:'The file could not be read now. Try again in a moment.'};
 };
 server.registerTool('get_file',{
  description:'Get a file of one of this person\'s Conversations, by the key read_messages or wait_for_reply named: one the Agent sent, or one this person attached or the Agent\'s tools changed there, as the browser reads them. It comes back as content the client can read: an image as an image, anything else as an embedded resource.',
  inputSchema:{
   conversation:z.string().min(1).describe('The Conversation id start_conversation or list_conversations answered.'),
   file:z.string().min(1).describe('The file\'s key, from the files of a message.'),
  },
 },async({conversation,file})=>{
  const read=await fetchFile(conversation,file);
  if(!('body' in read)) return failure(read.error);
  const data=Buffer.from(read.body).toString('base64');
  const note={type:'text' as const,text:JSON.stringify({name:read.name,type:read.type,size:read.body.byteLength,uri:read.uri})};
  if(read.type.startsWith('image/')) return {content:[note,{type:'image' as const,data,mimeType:read.type}]};
  return {content:[note,{type:'resource' as const,resource:{uri:read.uri,mimeType:read.type,blob:data}}]};
 });
 server.registerResource('conversation-file',new ResourceTemplate('gtmworks://conversation/{conversation}/file/{file}',{list:undefined}),{
  description:'A file of one of this person\'s Conversations (one the Agent sent, or one this person attached), read with the assistant\'s own token.',
 },async(uri,variables)=>{
  const read=await fetchFile(String(variables.conversation),String(variables.file));
  if(!('body' in read)) throw new Error(read.error);
  return {contents:[{uri:uri.href,mimeType:read.type,blob:Buffer.from(read.body).toString('base64')}]};
 });
}
